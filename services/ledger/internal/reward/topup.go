package reward

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/yourtal/services/ledger/internal/attest"
	"github.com/yourtal/services/ledger/internal/ledger"
	"github.com/yourtal/services/ledger/internal/store/sqlcgen"
)

// Best-score retries (owner decision 2026-12-04). A per_question campaign's
// first grant opens a per-viewer running total (ledger.campaign_earning); a
// retry that beats the best score is paid the difference as its own action,
// keyed by the attempt. Paying twice is ruled out four ways: the per-user
// lock and the row lock serialise concurrent retries, the delta is read
// under that lock in the grant's own transaction, the table's CHECK caps the
// total at the reward, and grant_external_ref_once pays an attempt once.

var (
	// ErrNotTopUpEligible — no running total to top up: not a per_question
	// campaign, no first grant yet, or the attempt names another session.
	ErrNotTopUpEligible = errors.New("reward: this campaign reward cannot be topped up")
	// errNoImprovement — the score does not beat the best already paid.
	errNoImprovement = errors.New("reward: the score does not beat the best already paid")
)

type campaignEarning struct {
	termsVersion  int
	sessionID     string
	questionCount int
	maxPoints     int64
	paidPoints    int64
	bestCorrect   int
}

type topUpClaim struct {
	correct int
}

// TopUpRequest is grantTopUp: one scored retry.
type TopUpRequest struct {
	CampaignID     string
	UserID         string
	TrustTier      int
	IdempotencyKey string
	// HoldID is the retry reserve hold, when one is live.
	HoldID    string
	Attempt   attest.Attempt
	Signature string
	AgeBand   AgeBand
}

// TopUpResult says what the retry added and where the running total stands.
// Grant is nil when nothing was paid (the score did not beat the best).
type TopUpResult struct {
	Grant       *GrantResult
	Points      int64
	BestCorrect int
	PaidPoints  int64
	MaxPoints   int64
}

// GrantTopUp pays a retry the share of its score above the best already
// paid, from the campaign's partner allocation, under the same caps, budget
// and risk gate as any grant. A replay of the same key answers the first
// result; a score that does not improve pays nothing and is not an error.
func (e *Engine) GrantTopUp(ctx context.Context, req TopUpRequest) (TopUpResult, error) {
	a := req.Attempt
	if len(e.attestationSecret) < attest.MinSecretBytes {
		return TopUpResult{}, fmt.Errorf("%w: no attestation secret is configured", ErrAttestation)
	}
	if err := attest.VerifyAttempt(e.attestationSecret, a, req.Signature); err != nil {
		return TopUpResult{}, fmt.Errorf("%w: %w", ErrAttestation, err)
	}
	if a.UserID != req.UserID || a.CampaignID != req.CampaignID {
		return TopUpResult{}, fmt.Errorf("%w: it attests another user or campaign", ErrAttestation)
	}
	if req.IdempotencyKey == "" {
		return TopUpResult{}, fmt.Errorf("reward: a top-up needs an idempotency key")
	}

	q := sqlcgen.New(e.pool)
	owner, terms, err := e.liveCampaignTerms(ctx, q, req.CampaignID, a.TermsVersion)
	if err != nil {
		return TopUpResult{}, err
	}
	if terms.ScoringRule != scoringPerQuestion || a.Asked != int(terms.QuestionCount) {
		return TopUpResult{}, fmt.Errorf("%w: terms %d score %s over %d questions",
			ErrNotTopUpEligible, a.TermsVersion, terms.ScoringRule, terms.QuestionCount)
	}
	earning, err := q.GetCampaignEarning(ctx, sqlcgen.GetCampaignEarningParams{
		UserID: req.UserID, CampaignID: optionalUUID(req.CampaignID),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return TopUpResult{}, fmt.Errorf("%w: no first grant for %s", ErrNotTopUpEligible, req.CampaignID)
	}
	if err != nil {
		return TopUpResult{}, fmt.Errorf("reading the running total: %w", err)
	}
	if earning.SessionID != a.SessionID || int(earning.TermsVersion) != a.TermsVersion {
		return TopUpResult{}, fmt.Errorf("%w: the attempt is not on the session that earned", ErrNotTopUpEligible)
	}

	if prior, found, err := e.topUpReplay(ctx, req, earning); found || err != nil {
		return prior, err
	}
	if prior, found, err := e.topUpKeyReplay(ctx, req, earning); found || err != nil {
		return prior, err
	}
	delta := QuestionShare(earning.MaxPoints, int(earning.QuestionCount), a.Correct) - earning.PaidPoints
	if delta <= 0 {
		return unchanged(earning), nil
	}
	allocationID, err := e.campaignAllocation(ctx, q, req.CampaignID, owner)
	if err != nil {
		return TopUpResult{}, err
	}
	hours, err := e.holdbackHours(ctx, req.TrustTier)
	if err != nil {
		return TopUpResult{}, err
	}

	def, _ := Definition(ActionWatchScoreTopUp)
	def.Points = delta // recomputed under the row lock in issue
	completion := attest.Completion{
		SessionID: a.SessionID, UserID: a.UserID, CampaignID: a.CampaignID,
		TermsVersion: a.TermsVersion, CompletedAt: a.SubmittedAt, Asked: a.Asked, Correct: a.Correct,
	}
	granted, err := e.Grant(ctx, GrantRequest{
		UserID: req.UserID, Action: ActionWatchScoreTopUp, ExternalRef: a.AttemptID,
		AllocationID: allocationID, HoldID: req.HoldID, CampaignID: req.CampaignID,
		HoldbackHours: &hours, IdempotencyKey: req.IdempotencyKey, AgeBand: req.AgeBand,
		def: &def, completion: &completion, topUp: &topUpClaim{correct: a.Correct},
	})
	switch {
	case errors.Is(err, errNoImprovement):
		// A concurrent retry raised the best first: this one adds nothing.
		return e.currentTotal(ctx, req)
	case errors.Is(err, ErrAlreadyGranted):
		if prior, found, replayErr := e.topUpReplay(ctx, req, earning); found || replayErr != nil {
			return prior, replayErr
		}
		return TopUpResult{}, err
	case err != nil:
		return TopUpResult{}, err
	}
	after, err := e.currentTotal(ctx, req)
	if err != nil {
		return TopUpResult{}, err
	}
	after.Grant, after.Points = &granted, granted.Points
	return after, nil
}

// topUpReplay answers an earlier grant for the same attempt: the same key
// replays it, another key is ErrAlreadyGranted.
func (e *Engine) topUpReplay(
	ctx context.Context, req TopUpRequest, earning sqlcgen.GetCampaignEarningRow,
) (TopUpResult, bool, error) {
	prior, err := sqlcgen.New(e.pool).GetGrantByExternalRef(ctx, sqlcgen.GetGrantByExternalRefParams{
		UserID: req.UserID, ActionType: string(ActionWatchScoreTopUp), ExternalRef: req.Attempt.AttemptID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return TopUpResult{}, false, nil
	}
	if err != nil {
		return TopUpResult{}, false, fmt.Errorf("reading an earlier top-up: %w", err)
	}
	if prior.IdempotencyKey == nil || *prior.IdempotencyKey != req.IdempotencyKey {
		return TopUpResult{}, true, fmt.Errorf("%w: %s/%s", ErrAlreadyGranted, ActionWatchScoreTopUp, req.Attempt.AttemptID)
	}
	result := unchanged(earning)
	result.Grant = &GrantResult{GrantID: prior.ID, Points: prior.Points, Region: e.region,
		GrantedAt: prior.CreatedAt.Time, UnlockAt: prior.UnlockAt.Time}
	result.Points = prior.Points
	return result, true, nil
}

// topUpKeyReplay answers a top-up already paid under this idempotency key, even
// when the replay names a fresh attempt: the same key always gets the first
// answer (as the fake ledger does), and a key used for another grant conflicts.
func (e *Engine) topUpKeyReplay(
	ctx context.Context, req TopUpRequest, earning sqlcgen.GetCampaignEarningRow,
) (TopUpResult, bool, error) {
	prior, err := sqlcgen.New(e.pool).GetGrantByIdempotencyKey(ctx, sqlcgen.GetGrantByIdempotencyKeyParams{
		UserID: req.UserID, IdempotencyKey: &req.IdempotencyKey,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return TopUpResult{}, false, nil
	}
	if err != nil {
		return TopUpResult{}, false, fmt.Errorf("reading an earlier top-up by key: %w", err)
	}
	if prior.ActionType != string(ActionWatchScoreTopUp) || prior.CampaignID != optionalUUID(req.CampaignID) {
		return TopUpResult{}, true, fmt.Errorf("%w: %s was used for another grant",
			ledger.ErrIdempotencyConflict, req.IdempotencyKey)
	}
	result := unchanged(earning)
	result.Grant = &GrantResult{GrantID: prior.ID, Points: prior.Points, Region: e.region,
		GrantedAt: prior.CreatedAt.Time, UnlockAt: prior.UnlockAt.Time}
	result.Points = prior.Points
	return result, true, nil
}

func (e *Engine) currentTotal(ctx context.Context, req TopUpRequest) (TopUpResult, error) {
	row, err := sqlcgen.New(e.pool).GetCampaignEarning(ctx, sqlcgen.GetCampaignEarningParams{
		UserID: req.UserID, CampaignID: optionalUUID(req.CampaignID),
	})
	if err != nil {
		return TopUpResult{}, fmt.Errorf("reading the running total: %w", err)
	}
	return unchanged(row), nil
}

func unchanged(row sqlcgen.GetCampaignEarningRow) TopUpResult {
	return TopUpResult{BestCorrect: int(row.BestCorrect), PaidPoints: row.PaidPoints, MaxPoints: row.MaxPoints}
}

// lockTopUp runs inside the grant's transaction: the points a top-up may add,
// read under the running total's row lock. errNoImprovement when none.
func lockTopUp(ctx context.Context, q *sqlcgen.Queries, req GrantRequest) (int64, error) {
	row, err := q.LockCampaignEarning(ctx, sqlcgen.LockCampaignEarningParams{
		UserID: req.UserID, CampaignID: optionalUUID(req.CampaignID),
	})
	if err != nil {
		return 0, fmt.Errorf("locking the running total: %w", err)
	}
	if req.topUp.correct <= int(row.BestCorrect) {
		return 0, errNoImprovement
	}
	delta := QuestionShare(row.MaxPoints, int(row.QuestionCount), req.topUp.correct) - row.PaidPoints
	if delta <= 0 {
		return 0, errNoImprovement
	}
	return delta, nil
}

// recordEarning writes the running total in the grant's transaction: opened
// by a per_question first grant, raised by a top-up. Anything else is a no-op.
func recordEarning(ctx context.Context, q *sqlcgen.Queries, req GrantRequest, points int64, region ledger.Region) error {
	switch {
	case req.earning != nil:
		ev := req.earning
		return wrapEarning(q.InsertCampaignEarning(ctx, sqlcgen.InsertCampaignEarningParams{
			UserID: req.UserID, CampaignID: optionalUUID(req.CampaignID), Region: string(region),
			TermsVersion: int32(ev.termsVersion), SessionID: ev.sessionID,
			QuestionCount: int32(ev.questionCount), MaxPoints: ev.maxPoints,
			PaidPoints: ev.paidPoints, BestCorrect: int32(ev.bestCorrect),
		}))
	case req.topUp != nil:
		row, err := q.LockCampaignEarning(ctx, sqlcgen.LockCampaignEarningParams{
			UserID: req.UserID, CampaignID: optionalUUID(req.CampaignID),
		})
		if err != nil {
			return fmt.Errorf("locking the running total: %w", err)
		}
		raised, err := q.RaiseCampaignEarning(ctx, sqlcgen.RaiseCampaignEarningParams{
			PaidPoints: row.PaidPoints + points, BestCorrect: int32(req.topUp.correct),
			UserID: req.UserID, CampaignID: optionalUUID(req.CampaignID),
		})
		if err != nil {
			return wrapEarning(err)
		}
		if raised != 1 {
			return errNoImprovement
		}
	}
	return nil
}

func wrapEarning(err error) error {
	if err != nil {
		return fmt.Errorf("recording the running total: %w", err)
	}
	return nil
}
