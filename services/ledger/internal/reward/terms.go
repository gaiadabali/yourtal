package reward

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/yourtal/services/ledger/internal/attest"
	"github.com/yourtal/services/ledger/internal/store/sqlcgen"
)

// A campaign reward is paid what the partner set, once (4.4.a-d). The
// amount comes from the terms version the viewer watched under, never from
// the campaign's editable config, and only on a completion apps/api attests.

var (
	// ErrAttestation — no verifiable completion attestation (EW-12).
	ErrAttestation = errors.New("reward: the completion attestation does not verify")
	// ErrCampaignNotLive — the campaign is unknown, or not live.
	ErrCampaignNotLive = errors.New("reward: the campaign is not live")
	// ErrPointsMismatch — the caller's points are not what the terms pay.
	ErrPointsMismatch = errors.New("reward: the points are not what the campaign's terms pay")
)

const (
	scoringWithBonus   = "base_plus_accuracy_bonus"
	scoringPerQuestion = "per_question"
)

// WithAttestationSecret sets the key apps/api signs completions with.
func (e *Engine) WithAttestationSecret(secret []byte) *Engine {
	e.attestationSecret = secret
	return e
}

// TermsPoints is what a completion earns under its terms (4.4.b): the base,
// plus the whole bonus only for a perfect score when the terms score accuracy
// (F96, as the terms card says and apps/api's pointsForCompletion pays). A
// timed-out question counts as asked and wrong (F10), so the base is always
// earned by a completed watch.
//
// per_question (owner decision 2026-12-04): reward R over N questions, k
// correct pays floor(R*k/N) (QuestionShare), plus the bonus only for a
// perfect FIRST attempt; this is always the first attempt, since retries are
// paid by TopUpPoints. apps/api's pointsForCompletion must agree: both run
// packages/contracts/src/watch/reward-vectors.json.
func TermsPoints(base, bonus int64, scoringRule string, asked, correct int) int64 {
	perfect := asked > 0 && correct >= asked
	if scoringRule == scoringPerQuestion {
		share := QuestionShare(base, asked, correct)
		if perfect {
			return share + bonus
		}
		return share
	}
	if scoringRule != scoringWithBonus || !perfect {
		return base
	}
	return base + bonus
}

// QuestionShare is floor(reward*k/n) with k clamped to 0..n, so n correct
// pays exactly reward and nothing above it is ever owed. n <= 0 pays 0.
func QuestionShare(reward int64, n, correct int) int64 {
	if n <= 0 || reward <= 0 {
		return 0
	}
	k := min(max(correct, 0), n)
	return reward * int64(k) / int64(n)
}

// MaxUpliftBps is the most a profile level may add to a campaign reward
// (+100%); apps/api's MAX_UPLIFT_BPS matches. A larger attested uplift is refused.
const MaxUpliftBps = 10_000

// ApplyUplift adds the profile-level uplift (owner 2026-12-07):
// points + floor(points*bps/10000). apps/api's applyUplift must agree: both
// run the uplift vectors in packages/contracts/src/watch/reward-vectors.json.
func ApplyUplift(points int64, bps int) int64 {
	if points <= 0 || bps <= 0 {
		return points
	}
	return points + points*int64(bps)/10_000
}

// TopUpPoints is what a retry adds over the best score already paid, never
// negative; a run of attempts always sums to QuestionShare(best) <= reward.
func TopUpPoints(reward int64, n, priorBest, correct int) int64 {
	return max(0, QuestionShare(reward, n, correct)-QuestionShare(reward, n, priorBest))
}

// campaignGrant resolves a reward request into the grant it may make: the
// points from the frozen terms, and the owner's partner allocation.
func (e *Engine) campaignGrant(ctx context.Context, req RewardRequest) (GrantRequest, error) {
	c := req.Completion
	if len(e.attestationSecret) < attest.MinSecretBytes {
		return GrantRequest{}, fmt.Errorf("%w: no attestation secret is configured", ErrAttestation)
	}
	if err := attest.Verify(e.attestationSecret, c, req.Signature); err != nil {
		return GrantRequest{}, fmt.Errorf("%w: %w", ErrAttestation, err)
	}
	if c.UserID != req.UserID || c.CampaignID != req.CampaignID {
		return GrantRequest{}, fmt.Errorf("%w: it attests another user or campaign", ErrAttestation)
	}

	q := sqlcgen.New(e.pool)
	owner, terms, err := e.liveCampaignTerms(ctx, q, req.CampaignID, c.TermsVersion)
	if err != nil {
		return GrantRequest{}, err
	}
	// per_question: the attested asked count is the frozen count, so every
	// share is computed over the same N the terms card promised.
	if terms.ScoringRule == scoringPerQuestion && c.Asked != int(terms.QuestionCount) {
		return GrantRequest{}, fmt.Errorf("%w: %d questions asked, the terms ask %d",
			ErrPointsMismatch, c.Asked, terms.QuestionCount)
	}
	if c.UpliftBps > MaxUpliftBps {
		return GrantRequest{}, fmt.Errorf("%w: an uplift of %d bps is above the %d cap",
			ErrPointsMismatch, c.UpliftBps, MaxUpliftBps)
	}
	// The uplift is paid from the campaign's own allocation, like the rest.
	points := ApplyUplift(
		TermsPoints(terms.RewardPoints, terms.AccuracyBonusPoints, terms.ScoringRule, c.Asked, c.Correct),
		c.UpliftBps)
	if req.Points != points {
		return GrantRequest{}, fmt.Errorf("%w: %d asked, the terms pay %d", ErrPointsMismatch, req.Points, points)
	}
	allocationID, err := e.campaignAllocation(ctx, q, req.CampaignID, owner)
	if err != nil {
		return GrantRequest{}, err
	}

	def, _ := Definition(ActionWatchCompleted)
	def.Points, def.Evidence, def.MarketingFunded = points, EvidenceNone, false
	grant := GrantRequest{
		UserID: req.UserID, Action: ActionWatchCompleted, ExternalRef: req.CampaignID,
		AllocationID: allocationID, HoldID: req.HoldID, CampaignID: req.CampaignID,
		IdempotencyKey: req.IdempotencyKey, def: &def, completion: &c,
		TimingSuspicious: req.TimingSuspicious,
		AgeBand:          req.AgeBand,
		AdFormat:         req.AdFormat,
	}
	if terms.ScoringRule == scoringPerQuestion {
		grant.earning = &campaignEarning{
			termsVersion: c.TermsVersion, sessionID: c.SessionID, questionCount: c.Asked,
			maxPoints: terms.RewardPoints, paidPoints: QuestionShare(terms.RewardPoints, c.Asked, c.Correct),
			bestCorrect: c.Correct,
		}
	}
	return grant, nil
}

// liveCampaignTerms reads a live campaign in this engine's region and one of
// its frozen terms versions.
func (e *Engine) liveCampaignTerms(
	ctx context.Context, q *sqlcgen.Queries, campaignID string, version int,
) (sqlcgen.CampaignCampaignOwner, sqlcgen.CampaignCampaignTerm, error) {
	campaign := optionalUUID(campaignID)
	owner, err := q.GetCampaignOwner(ctx, campaign)
	if errors.Is(err, pgx.ErrNoRows) {
		return owner, sqlcgen.CampaignCampaignTerm{}, fmt.Errorf("%w: no campaign %s", ErrCampaignNotLive, campaignID)
	}
	if err != nil {
		return owner, sqlcgen.CampaignCampaignTerm{}, fmt.Errorf("reading the campaign: %w", err)
	}
	if owner.State != "live" {
		return owner, sqlcgen.CampaignCampaignTerm{}, fmt.Errorf("%w: %s is %s", ErrCampaignNotLive, campaignID, owner.State)
	}
	if owner.Region != string(e.region) {
		return owner, sqlcgen.CampaignCampaignTerm{}, fmt.Errorf("%w: campaign %s is in %s", ErrRegionMismatch, campaignID, owner.Region)
	}
	terms, err := q.GetCampaignTerms(ctx, sqlcgen.GetCampaignTermsParams{CampaignID: campaign, Version: int32(version)})
	if errors.Is(err, pgx.ErrNoRows) {
		return owner, terms, fmt.Errorf("%w: no terms version %d", ErrCampaignNotLive, version)
	}
	if err != nil {
		return owner, terms, fmt.Errorf("reading the terms: %w", err)
	}
	return owner, terms, nil
}

// campaignAllocation is the campaign's own partner allocation, refusing any
// other funder (EM-05/EM-16) and receipt packages (F127).
func (e *Engine) campaignAllocation(
	ctx context.Context, q *sqlcgen.Queries, campaignID string, owner sqlcgen.CampaignCampaignOwner,
) (string, error) {
	config, err := q.GetRewardConfig(ctx, optionalUUID(campaignID))
	if errors.Is(err, pgx.ErrNoRows) {
		return "", fmt.Errorf("%w: campaign %s has no reward config", ErrWrongFunder, campaignID)
	}
	if err != nil {
		return "", fmt.Errorf("reading the reward config: %w", err)
	}
	allocation, err := q.GetAllocationWithRegion(ctx, config.AllocationID)
	if err != nil {
		return "", fmt.Errorf("%w: allocation %s: %w", ErrWrongFunder, config.AllocationID, err)
	}
	if allocation.FunderType != "partner" || allocation.FunderID != uuidText(owner.BusinessID) ||
		allocation.Region == nil || *allocation.Region != owner.Region {
		return "", fmt.Errorf("%w: allocation %s is not %s's partner allocation in %s",
			ErrWrongFunder, config.AllocationID, uuidText(owner.BusinessID), owner.Region)
	}
	if allocation.IsReceiptPackage {
		return "", fmt.Errorf("%w: allocation %s is a receipt package; it pays receipts only",
			ErrWrongFunder, config.AllocationID)
	}
	return config.AllocationID, nil
}

func uuidText(id pgtype.UUID) string {
	if !id.Valid {
		return ""
	}
	b := id.Bytes
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

func completionSession(c *attest.Completion) *string {
	if c == nil {
		return nil
	}
	return &c.SessionID
}

func completionInt(c *attest.Completion, field func(*attest.Completion) int) *int32 {
	if c == nil {
		return nil
	}
	value := int32(field(c))
	return &value
}
