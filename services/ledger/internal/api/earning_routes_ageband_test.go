package api_test

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/yourtal/services/ledger/internal/attest"
)

// campaignPayingFor is its own small, disposable AU campaign paying exactly
// points per completion, owned by business — several of these, sharing one
// purchased allocation, let ONE user accumulate points across several
// distinct completions (a real GrantReward pays a given user at most once
// per campaign, so crossing a cap needs several campaigns, not one).
func campaignPayingFor(t *testing.T, s *server, business string, points int64) string {
	t.Helper()
	ctx := context.Background()
	var campaignID string
	if err := s.owner.QueryRow(ctx, `
		INSERT INTO campaign.campaigns
			(id, kind, title, merchant_id, merchant_name, synopsis, duration_seconds,
			 estimated_data_mb, reward_points, question_count, scoring_rule,
			 lifecycle_state, published_at, business_id, region, audience, content_category,
			 poster_url, teaser_url, hls_url, aspect, estimated_bytes,
			 starts_at, ends_at, open_viewing, teaser_start_seconds)
		VALUES
			(gen_random_uuid(), 'quick', 'ageband cap fixture', gen_random_uuid(), 'ageband merchant',
			 'fixture', 30, 5, $1, 0, 'base_only',
			 'live', now(), $2, 'AU', 'all_ages', 'entertainment',
			 'https://example.test/poster.jpg', 'https://example.test/teaser.m3u8',
			 'https://example.test/hls.m3u8', '16:9', 1000000,
			 now(), now() + interval '30 days', false, 0)
		RETURNING id::text`, points, business).Scan(&campaignID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		// campaign.terms_version and .reward_config cascade off campaign.campaigns.
		_, _ = s.owner.Exec(context.Background(), `DELETE FROM campaign.campaigns WHERE id = $1`, campaignID)
	})
	return campaignID
}

func fundedCampaign(t *testing.T, s *server, business string, points int64, allocationID string) string {
	t.Helper()
	ctx := context.Background()
	campaignID := campaignPayingFor(t, s, business, points)
	if _, err := s.owner.Exec(ctx, `INSERT INTO campaign.terms_version
			(campaign_id, version, reward_points, question_count, scoring_rule, duration_seconds, effective_from, accuracy_bonus_points)
		VALUES ($1, 1, $2, 0, 'base_only', 600, now(), 0)`, campaignID, points); err != nil {
		t.Fatal(err)
	}
	if _, err := s.owner.Exec(ctx, `INSERT INTO campaign.reward_config
			(campaign_id, allocation_id, funder_type, max_points_for_campaign, reward_points_per_completion, accuracy_bonus_points)
		VALUES ($1, $2, 'partner', 1000000, $3, 0)`, campaignID, allocationID, points); err != nil {
		t.Fatal(err)
	}
	return campaignID
}

// grantRewardBody is one attested grantReward call, with its ageBand.
func grantRewardBody(campaignID, userID, ageBand string, points int64) map[string]any {
	completion := attest.Completion{SessionID: unique("session"), UserID: userID, CampaignID: campaignID,
		TermsVersion: 1, CompletedAt: time.Now().UTC().Truncate(time.Second)}
	body := map[string]any{
		"campaignId": campaignID, "userId": userID, "region": "AU", "points": points,
		"trustTier": 3, "idempotencyKey": unique("grant"),
		"attestation": map[string]any{
			"sessionId": completion.SessionID, "termsVersion": 1,
			"completedAt": completion.CompletedAt.Format(time.RFC3339), "asked": 0, "correct": 0,
			"signature": attest.Sign(attestationSecret, completion),
		},
	}
	if ageBand != "" {
		body["ageBand"] = ageBand
	}
	return body
}

// The field is required — an absent ageBand is refused rather than silently
// treated as adult, and "adult" is the only value accepted.
func TestAGrantWithNoAgeBandIsRefused(t *testing.T) {
	s := newServer(t)
	business := uuid()
	var alloc struct {
		AllocationID string `json:"allocationId"`
	}
	s.mustCall("/allocations/purchase", map[string]any{
		"businessId": business, "region": "AU", "currency": "AUD", "points": 1_000,
		"paidMinor": 45_000, "idempotencyKey": unique("buy"),
	}, &alloc)
	campaign := fundedCampaign(t, s, business, 60, alloc.AllocationID)

	// ageBandFor's own 400 is a plain bad-request refusal (engineFor's
	// "unknown_region" shape), not one of the closed ledger-error codes
	// a.fail's contractCodes table answers flat — httpx's own
	// {"error":{"code",...}} envelope (docs/13 section 5), not {"code",...}.
	type badRequest struct {
		Error struct {
			Code string `json:"code"`
		} `json:"error"`
	}

	body := grantRewardBody(campaign, uuid(), "", 60) // ageBand omitted
	var refusal badRequest
	if code := s.call("/rewards/grants", body, &refusal); code != http.StatusBadRequest || refusal.Error.Code != "unknown_age_band" {
		t.Errorf("no ageBand: %d %s, want 400 unknown_age_band", code, refusal.Error.Code)
	}

	for _, band := range []string{"teen", "toddler"} {
		body["ageBand"] = band
		if code := s.call("/rewards/grants", body, &refusal); code != http.StatusBadRequest || refusal.Error.Code != "unknown_age_band" {
			t.Errorf("ageBand=%s: %d %s, want 400 unknown_age_band", band, code, refusal.Error.Code)
		}
	}
}
