// Package api is the ledger's HTTP surface: packages/contracts'
// ledger-internal contract, over signed loopback calls from apps/api and
// apps/worker (serviceauth wraps every route). Handlers decode, call an
// engine and encode; no business rule lives here.
//
// Every route is a POST with a JSON body, as HttpLedgerClient sends them.
// Money is a JSON number of minor units or points: the contract caps both
// well below 2^53, so a JSON number is exact. A refusal the contract names
// answers {"code", "message"} with the closed ledger-error code; anything
// else answers the httpx error shape.
package api

import (
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/yourtal/services/ledger/internal/burn"
	"github.com/yourtal/services/ledger/internal/capture"
	"github.com/yourtal/services/ledger/internal/escrow"
	"github.com/yourtal/services/ledger/internal/httpx"
	"github.com/yourtal/services/ledger/internal/ledger"
	"github.com/yourtal/services/ledger/internal/pricing"
	"github.com/yourtal/services/ledger/internal/proof"
	"github.com/yourtal/services/ledger/internal/reward"
	"github.com/yourtal/services/ledger/internal/risk"
	"github.com/yourtal/services/ledger/internal/serviceauth"
	"github.com/yourtal/services/ledger/internal/settlement"
)

// API holds the engines. One reward engine per region: AU and ID never share
// an account or a transfer.
type API struct {
	logger     *slog.Logger
	pool       *pgxpool.Pool
	ledger     *ledger.Ledger
	pricing    *pricing.Engine
	rewards    map[ledger.Region]*reward.Engine
	burns      *burn.Engine
	escrows    *escrow.Engine
	captures   *capture.Engine
	proof      *proof.Checker
	risk       *risk.Gate
	settlement *settlement.Engine
	// devEnabled gates /dev/* (2.3.f's /dev/clock). false unless main.go
	// calls EnableDevRoutes, which it only does when APP_ENV is dev or
	// staging — unset or production means disabled, the same fail-closed
	// default as serviceauth's missing-secret case above it.
	devEnabled bool
}

// EnableDevRoutes turns on /dev/* (staging's /dev/clock, 2.3.f). Call it only
// when APP_ENV is "dev" or "staging" — see cmd/ledger/main.go.
func (a *API) EnableDevRoutes(enabled bool) *API {
	a.devEnabled = enabled
	return a
}

// New wires the engines. attestationSecret verifies apps/api's completion
// attestations (4.4.c); without one, no campaign reward can be paid.
func New(logger *slog.Logger, pool *pgxpool.Pool, attestationSecret []byte) *API {
	book := ledger.New(pool)
	escrows := escrow.New(pool, book)
	// 10.4.a: the real RiskGate (YT-0054), one per region same as the
	// reward engines themselves — it writes ledger.risk_flag tagged with
	// whichever region raised it, and auto-holds through the same escrow
	// engine the reward engines' region map shares.
	gate := risk.New(pool, book, escrows)
	return &API{
		logger: logger, pool: pool, ledger: book, pricing: pricing.New(pool), burns: burn.New(pool, book),
		escrows: escrows, captures: capture.New(pool, book), proof: proof.New(pool, proof.LoggingAlerter{Logger: logger}),
		risk: gate, settlement: settlement.New(pool, book),
		rewards: map[ledger.Region]*reward.Engine{
			ledger.RegionAU: reward.New(pool, book, gate, ledger.RegionAU).WithAttestationSecret(attestationSecret),
			ledger.RegionID: reward.New(pool, book, gate, ledger.RegionID).WithAttestationSecret(attestationSecret),
		},
	}
}

// Routes is the contract's paths, as HttpLedgerClient calls them. main.go
// mounts it at /v1 behind serviceauth.
func (a *API) Routes() chi.Router {
	r := chi.NewRouter()

	// services/voucher signs as "voucher" and reaches only its own routes.
	r.Post("/captures", a.captureVoucher)
	// 10.2.b: the expiry sweep's own outbox posts here, same caller as /captures.
	r.Post("/vouchers/expire", a.expireVoucherLiability)
	r.With(a.onlyCaller("voucher")).Post("/proof/voucher-heads", a.anchorVoucherHeads)

	r.Group(func(r chi.Router) {
		r.Use(a.refuseCaller("voucher"))
		a.platformRoutes(r)
	})
	return r
}

func (a *API) platformRoutes(r chi.Router) {
	r.Post("/pricing/quote", a.quote)
	r.Post("/pricing/quote/lock", a.lockQuote)
	r.Post("/pricing/listing", a.priceListing)
	r.Post("/pricing/purchase-quote", a.quotePurchase)
	r.Post("/pricing/points-value", a.valuePoints)
	r.Post("/pricing/package-tiers", a.packageTiers)
	r.Post("/pricing/package-tiers/check", a.checkPackageTiers)
	r.Post("/pricing/package-quote", a.quotePackage)
	r.Post("/pricing/receipt-package-tiers", a.receiptPackageTiers)

	r.Post("/allocations/purchase", a.purchasePoints)
	r.Post("/allocations/list", a.listAllocations)
	r.Post("/allocations/get", a.getAllocation)
	r.Post("/allocations/hold", a.hold)
	r.Post("/allocations/hold/consume", a.consume)
	r.Post("/allocations/hold/release", a.release)
	r.Post("/grants/return", a.returnGrant)
	r.Post("/campaigns/spend", a.campaignSpend)
	r.Post("/campaigns/budgets", a.campaignBudgets)

	r.Post("/rewards/grants", a.grantReward)
	r.Post("/rewards/topups", a.grantTopUp)
	r.Post("/actions/grants", a.grantAction)
	r.Post("/burns", a.burnForVoucher)
	r.Post("/burns/get", a.getBurn)
	r.Post("/burns/reinstate", a.reinstateBurn)
	r.Post("/releases/unnotified", a.unnotifiedReleases)
	r.Post("/releases/notified", a.releasesNotified)

	// 10.2.d: the 30/7-day points-expiring warning outbox.
	r.Post("/economy/expiry/unnotified", a.unnotifiedPointsExpiry)
	r.Post("/economy/expiry/notified", a.pointsExpiryNotified)

	r.Post("/wallet/balance", a.balance)
	r.Post("/escrow", a.escrow)
	r.Post("/escrow/release", a.releaseEscrow)
	r.Post("/wallet/history", a.history)

	// 10.4/10.5: the manual-review queue.
	r.Post("/risk/queue/list", a.riskQueueList)
	r.Post("/risk/queue/release", a.riskQueueRelease)
	r.Post("/risk/queue/suspend", a.riskQueueSuspend)

	r.Post("/economy/coverage", a.coverage)
	r.Post("/economy/daily", a.economyDaily)
	r.Post("/economy/receipt-programme-stats", a.receiptProgrammeStats)
	r.Post("/economy/rates/propose", a.proposeRate)
	r.Post("/economy/rates/approve", a.approveRate)
	r.Post("/economy/marketing/fund", a.fundMarketing)

	// 10.1: statements are generated only by apps/worker's weekly job (it is
	// the one caller that knows a business's region without inferring it);
	// everyone else only lists, disputes, resolves or approves what already
	// exists.
	r.With(a.onlyCaller("worker")).Post("/economy/statements/generate", a.generateStatement)
	r.With(a.onlyCaller("worker")).Post("/economy/statements/due", a.dueStatements)
	r.Post("/economy/statements", a.statements)
	r.Post("/economy/statements/queue", a.statementQueue)
	r.Post("/economy/statements/dispute", a.disputeStatement)
	r.Post("/economy/statements/resolve", a.resolveStatementDispute)
	r.Post("/economy/payouts/approve", a.approvePayout)
	// 10.5.b's K13 recovery line and 10.1.c/10.2.b's expiry release.
	r.Post("/economy/captures/recover", a.recoverCapture)
	r.Post("/economy/vouchers/release-liability", a.releaseVoucherLiability)

	// 10.3.b: every day proved so far — apps/api republishes this with no
	// auth of its own at GET /api/proof/roots (F11).
	r.Post("/proof/roots", a.proofRoots)

	// Dev/staging only (2.3.f); the handler itself 404s unless
	// EnableDevRoutes(true) was called, so this line is safe to register
	// unconditionally.
	r.Post("/dev/advance-holdback", a.advanceHoldback)

	// Settings are apps/api's own store (1.2.f); the ledger only reads them.
	for _, path := range []string{"/settings/list", "/settings/propose", "/settings/approve"} {
		r.Post(path, a.notImplemented)
	}
}

// onlyCaller answers 403 to every signed caller but one.
func (a *API) onlyCaller(caller string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if serviceauth.Caller(r.Context()) != caller {
				httpx.WriteError(w, a.logger, http.StatusForbidden, "permission_error", "caller_not_allowed",
					"this caller may not use this route")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

// refuseCaller answers 403 to a signed caller that has no business here.
func (a *API) refuseCaller(caller string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if serviceauth.Caller(r.Context()) == caller {
				httpx.WriteError(w, a.logger, http.StatusForbidden, "permission_error", "caller_not_allowed",
					"this caller may not use this route")
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}

func (a *API) notImplemented(w http.ResponseWriter, _ *http.Request) {
	httpx.WriteError(w, a.logger, http.StatusNotImplemented, "api_error", "not_implemented",
		"not implemented: this ledger-internal operation is not served by the ledger yet")
}

// decode reads a JSON body into dst, refusing unknown fields so a caller's
// typo is an error rather than a silently ignored input.
func (a *API) decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(dst); err != nil {
		httpx.WriteError(w, a.logger, http.StatusBadRequest, "invalid_request_error", "malformed_json", err.Error())
		return false
	}
	return true
}

func (a *API) engineFor(w http.ResponseWriter, value string) (*reward.Engine, ledger.Region, bool) {
	region := ledger.Region(value)
	engine, ok := a.rewards[region]
	if !ok {
		httpx.WriteError(w, a.logger, http.StatusBadRequest, "invalid_request_error", "unknown_region",
			"region must be AU or ID")
	}
	return engine, region, ok
}

// contractCodes maps engine refusals to the closed ledger-error enum.
var contractCodes = []struct {
	err  error
	code string
}{
	{ledger.ErrInsufficientFunds, "insufficient_available"},
	{pricing.ErrQuoteExpired, "quote_expired"},
	{reward.ErrAllocationExhausted, "allocation_exhausted"},
	{reward.ErrOverCampaignMax, "campaign_cap_reached"},
	{reward.ErrCampaignDailyCap, "campaign_daily_cap_reached"},
	{reward.ErrUserCapReached, "velocity_capped"},
	{reward.ErrDeviceCapReached, "velocity_capped"},
	{reward.ErrIPCapReached, "velocity_capped"},
	{reward.ErrEarnCapReached, "velocity_capped"},
	// 10.4.a: the real RiskGate's refusal reuses the same closed code as the
	// velocity caps above — a caller already switches on "velocity_capped"
	// to show a generic "try again later", which is the right answer here
	// too; the actual signal that tripped it is for 10.5's queue, not the
	// caller mid-request.
	{reward.ErrRiskRefused, "velocity_capped"},
	{reward.ErrSolvencyBlocked, "solvency_blocked"},
	{reward.ErrRegionMismatch, "region_mismatch"},
	{burn.ErrRegionMismatch, "region_mismatch"},
	{burn.ErrPriceNotHeld, "quote_expired"},
	{pricing.ErrRegionMismatch, "region_mismatch"},
	{reward.ErrAlreadyGranted, "already_granted"},
	{ledger.ErrIdempotencyConflict, "idempotency_conflict"},
	{ledger.ErrMixedCurrency, "currency_mismatch"},
	// An unknown quote is answered like an expired one: either way the
	// caller's next step is a fresh quote.
	{pricing.ErrQuoteNotFound, "quote_expired"},
	// The closed enum has no two-person code; the contract answers a
	// self-approval with already_granted, as its fake does.
	{pricing.ErrSameApprover, "already_granted"},
	{reward.ErrSameApprover, "already_granted"},
	{pricing.ErrCurrencyMismatch, "currency_mismatch"},
	{capture.ErrRegionMismatch, "region_mismatch"},
	{settlement.ErrDisputeWindowOpen, "dispute_window_open"},
	{settlement.ErrNotOpen, "statement_not_open"},
}

// fail answers an engine error: a contract code as 409, a missing thing as
// 404, a refused input as 400, and anything else as a logged 500.
func (a *API) fail(w http.ResponseWriter, err error) {
	for _, known := range contractCodes {
		if errors.Is(err, known.err) {
			httpx.WriteJSON(w, a.logger, http.StatusConflict, map[string]string{"code": known.code, "message": err.Error()})
			return
		}
	}
	switch {
	case errors.Is(err, pricing.ErrQuoteNotFound), errors.Is(err, burn.ErrNotFound),
		errors.Is(err, burn.ErrListingNotPriced), errors.Is(err, escrow.ErrNotFound),
		errors.Is(err, capture.ErrNotFound), errors.Is(err, settlement.ErrNotFound), errors.Is(err, errNotFound):
		httpx.WriteError(w, a.logger, http.StatusNotFound, "invalid_request_error", "not_found", err.Error())
	case errors.Is(err, pricing.ErrNotAPack), errors.Is(err, pricing.ErrNoRateInForce),
		errors.Is(err, pricing.ErrMarginTooThin), errors.Is(err, pricing.ErrSameApprover),
		errors.Is(err, pricing.ErrRateCutTooSoon), errors.Is(err, reward.ErrSameApprover),
		errors.Is(err, pricing.ErrNoTierCatalogue), errors.Is(err, pricing.ErrTierCatalogue),
		errors.Is(err, pricing.ErrUnknownTier), errors.Is(err, pricing.ErrTierBelowBacking),
		errors.Is(err, pricing.ErrTierPointsMismatch),
		errors.Is(err, reward.ErrUnderpriced), errors.Is(err, reward.ErrWrongFunder),
		errors.Is(err, reward.ErrNotReceiptFunder), errors.Is(err, reward.ErrUnknownProgramme),
		errors.Is(err, reward.ErrProgrammeNeedsTier),
		errors.Is(err, reward.ErrUnknownAction), errors.Is(err, reward.ErrAttestation),
		errors.Is(err, reward.ErrCampaignNotLive), errors.Is(err, reward.ErrPointsMismatch),
		errors.Is(err, reward.ErrNotTopUpEligible),
		errors.Is(err, escrow.ErrInvalid), errors.Is(err, settlement.ErrInvalid),
		errors.Is(err, settlement.ErrInvalidPeriod), errors.Is(err, settlement.ErrNotDisputed),
		errors.Is(err, errBadRequest):
		httpx.WriteError(w, a.logger, http.StatusBadRequest, "invalid_request_error", "refused", err.Error())
	default:
		a.logger.Error("ledger request failed", "error", err)
		httpx.WriteError(w, a.logger, http.StatusInternalServerError, "api_error", "internal_error", "something went wrong")
	}
}

var (
	errNotFound   = errors.New("not found")
	errBadRequest = errors.New("bad request")
)

func iso(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }
