package reward

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/yourtal/services/ledger/internal/attest"
	"github.com/yourtal/services/ledger/internal/ledger"
	"github.com/yourtal/services/ledger/internal/settings"
	"github.com/yourtal/services/ledger/internal/store/sqlcgen"
)

// The ledger-internal contract's earning operations (grantReward,
// grantAction, purchasePoints), on top of Grant and RecordPurchase.

// ErrOverCampaignMax — the campaign's total budget (reward_config's
// max_points_for_campaign) is spent, counting live session holds (14.2).
var ErrOverCampaignMax = errors.New("reward: the campaign's budget is spent")

// RewardRequest is grantReward: one completed campaign.
type RewardRequest struct {
	CampaignID     string
	UserID         string
	Points         int64
	TrustTier      int
	IdempotencyKey string
	HoldID         string
	// Completion and Signature are apps/api's attestation (4.4.c).
	Completion attest.Completion
	Signature  string
	// TimingSuspicious is 10.4.a's own signal — see RiskCheck.
	TimingSuspicious bool
	// AgeBand is 12.1.c's teen/adult cap selector (required by the contract's
	// grantReward handler — see earning_routes.go).
	AgeBand AgeBand
	// AdFormat is the billed format (video, short, image, audio); empty
	// from a caller that does not send it (docs/16 AA7).
	AdFormat string
}

// GrantReward pays a completed campaign what its frozen terms promise, on a
// completion apps/api attests, from the owner's partner allocation, once per
// user per campaign (4.4.a-d). A replay of the same key returns the grant;
// the same key with other points is a conflict.
func (e *Engine) GrantReward(ctx context.Context, req RewardRequest) (GrantResult, error) {
	grant, err := e.campaignGrant(ctx, req)
	if err != nil {
		return GrantResult{}, err
	}
	return e.contractGrant(ctx, grant, req.TrustTier)
}

// ActionRequest is grantAction: a streak, receipt or goodwill credit.
type ActionRequest struct {
	Kind           string // streak | receipt | goodwill
	UserID         string
	Points         int64
	TrustTier      int
	IdempotencyKey string
	DeviceID       string
	IPAddress      string
	// AgeBand is 12.1.c's teen/adult cap selector (required by the
	// contract's grantAction handler — see earning_routes.go).
	AgeBand AgeBand
	// PartnerID is the partner that reported a receipt (F127), whose
	// funder's receipt package pays it. Required for receipts.
	PartnerID string
}

var actionKinds = map[string]ActionType{
	"streak": ActionDailyStreak, "receipt": ActionReceiptScanned, "goodwill": ActionGoodwill,
}

// GrantAction pays a streak or goodwill credit from the region's marketing
// budget, every point backed by marketing cash as it is issued (K6), and a
// receipt from its partner's receipt package (F127, drawReceipt).
func (e *Engine) GrantAction(ctx context.Context, req ActionRequest) (GrantResult, error) {
	action, known := actionKinds[req.Kind]
	if !known {
		return GrantResult{}, fmt.Errorf("%w: %q", ErrUnknownAction, req.Kind)
	}
	if req.Points <= 0 || req.IdempotencyKey == "" {
		return GrantResult{}, fmt.Errorf("reward: an action needs points and an idempotency key")
	}
	def, _ := Definition(action)
	def.Points, def.Evidence = req.Points, EvidenceNone
	grant := GrantRequest{
		UserID: req.UserID, Action: action, ExternalRef: req.IdempotencyKey,
		IdempotencyKey: req.IdempotencyKey, def: &def,
		DeviceID: req.DeviceID, IPAddress: req.IPAddress,
		AgeBand: req.AgeBand,
	}
	if action == ActionReceiptScanned {
		// Refused before the replay, as the fake does: a receipt names its partner.
		if req.PartnerID == "" {
			return GrantResult{}, errNoPartner
		}
		grant.PartnerID = req.PartnerID
	} else {
		budget, err := e.marketingBudget(ctx)
		if err != nil {
			return GrantResult{}, err
		}
		grant.AllocationID = budget
	}
	return e.contractGrant(ctx, grant, req.TrustTier)
}

// contractGrant is Grant with the contract's replay rule and the tier's
// holdback. The replay runs before any funding is looked up, so a paid
// receipt stays a duplicate after its package is spent. A receipt's replay
// answers the first grant even if its points differ: the receipt rate may
// have changed since (F127).
func (e *Engine) contractGrant(ctx context.Context, req GrantRequest, tier int) (GrantResult, error) {
	if replay, found, err := e.replay(ctx, req); found || err != nil {
		return replay, err
	}
	hours, err := e.holdbackHours(ctx, tier)
	if err != nil {
		return GrantResult{}, err
	}
	req.HoldbackHours = &hours
	granted, err := e.Grant(ctx, req)
	if errors.Is(err, ErrAlreadyGranted) {
		// A concurrent request with this key was paid first: answer it.
		if replay, found, replayErr := e.replay(ctx, req); found || replayErr != nil {
			return replay, replayErr
		}
	}
	return granted, err
}

// replay answers an earlier grant of the same external ref: the grant for
// the same key, a conflict for the same key with other points, or
// ErrAlreadyGranted for another key. found is false when there is none.
func (e *Engine) replay(ctx context.Context, req GrantRequest) (result GrantResult, found bool, err error) {
	prior, err := sqlcgen.New(e.pool).GetGrantByExternalRef(ctx, sqlcgen.GetGrantByExternalRefParams{
		UserID: req.UserID, ActionType: string(req.Action), ExternalRef: req.ExternalRef,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return GrantResult{}, false, nil
	}
	if err != nil {
		return GrantResult{}, false, fmt.Errorf("reading an earlier grant: %w", err)
	}
	sameKey := prior.IdempotencyKey != nil && *prior.IdempotencyKey == req.IdempotencyKey
	switch {
	case sameKey && (prior.Points == req.def.Points || req.Action == ActionReceiptScanned):
		return GrantResult{GrantID: prior.ID, Points: prior.Points, Region: e.region,
			GrantedAt: prior.CreatedAt.Time, UnlockAt: prior.UnlockAt.Time}, true, nil
	case sameKey:
		return GrantResult{}, true, fmt.Errorf("%w: %s was granted %d points",
			ledger.ErrIdempotencyConflict, req.IdempotencyKey, prior.Points)
	default:
		return GrantResult{}, true, fmt.Errorf("%w: %s/%s", ErrAlreadyGranted, req.Action, req.ExternalRef)
	}
}

// holdbackHours is the tier's holdback from the region's settings (F12).
func (e *Engine) holdbackHours(ctx context.Context, tier int) (int32, error) {
	if tier < 0 || tier > 3 {
		return 0, fmt.Errorf("reward: trust tier %d is not 0-3", tier)
	}
	raw, err := settings.New(e.pool).Get(ctx, string(e.region), "holdback_hours_by_tier")
	if err != nil {
		return 0, err
	}
	var byTier map[string]int32
	if raw == nil || json.Unmarshal(raw, &byTier) != nil {
		return 0, fmt.Errorf("%w: holdback_hours_by_tier for %s", ErrCapsNotConfigured, e.region)
	}
	hours, ok := byTier[fmt.Sprintf("tier%d", tier)]
	if !ok {
		return 0, fmt.Errorf("%w: no holdback for tier %d in %s", ErrCapsNotConfigured, tier, e.region)
	}
	return hours, nil
}

// marketingBudget is the region's standing marketing allocation. It is only
// a points budget: the limit that matters is marketing cash, checked on
// every grant (K6).
func (e *Engine) marketingBudget(ctx context.Context) (string, error) {
	id := "alloc_marketing_" + string(e.region)
	if _, err := sqlcgen.New(e.pool).GetAllocation(ctx, id); err == nil {
		return id, nil
	}
	if err := e.CreateAllocation(ctx, id, "marketing", "platform", marketingBudgetPoints); err != nil {
		// Another request created it first.
		if _, getErr := sqlcgen.New(e.pool).GetAllocation(ctx, id); getErr != nil {
			return "", err
		}
	}
	return id, nil
}

const marketingBudgetPoints = 1_000_000_000_000

// PurchasePoints is purchasePoints: RecordPurchase keyed by the caller's
// idempotency key. A replay returns the allocation it created; the same key
// with other amounts, or another programme, is a conflict.
func (e *Engine) PurchasePoints(ctx context.Context, req PurchaseRequest) (PurchaseResult, error) {
	queries := sqlcgen.New(e.pool)
	prior, err := queries.GetPointPurchase(ctx, req.ID)
	if err == nil {
		receipts, err := queries.IsReceiptPackage(ctx, prior.AllocationID)
		if err != nil {
			return PurchaseResult{}, fmt.Errorf("reading an earlier purchase's programme: %w", err)
		}
		priorProgramme := ""
		if receipts {
			priorProgramme = ProgrammeReceipts
		}
		if prior.PartnerID != req.PartnerID || prior.Points != req.Points ||
			prior.AmountMinor != req.AmountMinor || prior.Currency != req.Currency ||
			priorProgramme != req.Programme {
			return PurchaseResult{}, fmt.Errorf("%w: purchase %s", ledger.ErrIdempotencyConflict, req.ID)
		}
		return PurchaseResult{PurchaseID: prior.ID, AllocationID: prior.AllocationID, CashTransfer: prior.CashTransferID}, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return PurchaseResult{}, fmt.Errorf("reading an earlier purchase: %w", err)
	}
	return e.RecordPurchase(ctx, req)
}
