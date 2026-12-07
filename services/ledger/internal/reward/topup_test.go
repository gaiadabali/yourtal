package reward_test

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/yourtal/services/ledger/internal/attest"
	"github.com/yourtal/services/ledger/internal/ledger"
	"github.com/yourtal/services/ledger/internal/reward"
)

// Best-score retries (owner decision 2026-12-04): a per_question campaign
// pays floor(R*k/N) for its first attempt, and each retry only the
// difference over the best score, never twice and never past R.

// perQuestion adds a per_question terms version (R = base, N questions,
// first-attempt bonus) to a fresh live campaign and returns it.
func perQuestion(t *testing.T, engine *reward.Engine, base, bonus int64, questions int) liveCampaign {
	t.Helper()
	c := newLiveCampaign(t, engine, base, 0, 1_000_000)
	c.Terms++
	if _, err := ownerPool(t).Exec(context.Background(), `
		INSERT INTO campaign.terms_version (campaign_id, version, reward_points, question_count, scoring_rule,
			duration_seconds, effective_from, accuracy_bonus_points)
		VALUES ($1, $2, $3, $4, 'per_question', 600, now(), $5)`, c.ID, c.Terms, base, questions, bonus); err != nil {
		t.Fatal(err)
	}
	return c
}

// firstGrant pays the first attempt and returns its session id.
func (c liveCampaign) firstGrant(t *testing.T, engine *reward.Engine, user string, points int64, asked, correct int) string {
	t.Helper()
	req := c.reward(user, points, asked, correct, 3)
	if _, err := engine.GrantReward(context.Background(), req); err != nil {
		t.Fatalf("first grant: %v", err)
	}
	return req.Completion.SessionID
}

func (c liveCampaign) retry(user, session string, asked, correct int) reward.TopUpRequest {
	a := attest.Attempt{AttemptID: freshUser(), SessionID: session, UserID: user, CampaignID: c.ID,
		TermsVersion: c.Terms, SubmittedAt: time.Now().UTC().Truncate(time.Second), Asked: asked, Correct: correct}
	return reward.TopUpRequest{CampaignID: c.ID, UserID: user, TrustTier: 3,
		IdempotencyKey: "watch-topup:" + a.AttemptID, Attempt: a, Signature: attest.SignAttempt(attestationSecret, a)}
}

func pending(t *testing.T, engine *reward.Engine, user string) int64 {
	t.Helper()
	_, pool := rewardEngine(t)
	b, _ := ledger.New(pool).Balance(context.Background(), ledger.UserAccountID(user, ledger.PurposeAvailable))
	p, _ := ledger.New(pool).Balance(context.Background(), ledger.UserAccountID(user, ledger.PurposePending))
	return b + p
}

func TestARetryTopsUpOnlyTheDifference(t *testing.T) {
	engine, _ := rewardEngine(t)
	ctx := context.Background()
	c := perQuestion(t, engine, 100, 40, 5)
	user := freshUser()

	// 3 of 5 pays 60; the bonus needs a perfect FIRST attempt.
	if _, err := engine.GrantReward(ctx, c.reward(user, 160, 5, 3, 3)); !errors.Is(err, reward.ErrPointsMismatch) {
		t.Fatalf("a bonus on 3/5: %v", err)
	}
	session := c.firstGrant(t, engine, user, 60, 5, 3)

	lower, err := engine.GrantTopUp(ctx, c.retry(user, session, 5, 2))
	if err != nil || lower.Grant != nil || lower.Points != 0 || lower.PaidPoints != 60 {
		t.Fatalf("a lower retry: %+v, %v", lower, err)
	}
	four := c.retry(user, session, 5, 4)
	got, err := engine.GrantTopUp(ctx, four)
	if err != nil || got.Points != 20 || got.PaidPoints != 80 || got.BestCorrect != 4 {
		t.Fatalf("4/5: %+v, %v", got, err)
	}
	if replay, err := engine.GrantTopUp(ctx, four); err != nil || replay.Grant == nil || replay.Grant.GrantID != got.Grant.GrantID {
		t.Fatalf("a replay: %+v, %v", replay, err)
	}
	other := four
	other.IdempotencyKey = "another-key"
	if _, err := engine.GrantTopUp(ctx, other); !errors.Is(err, reward.ErrAlreadyGranted) {
		t.Errorf("the same attempt under another key: %v", err)
	}
	perfect, err := engine.GrantTopUp(ctx, c.retry(user, session, 5, 5))
	if err != nil || perfect.Points != 20 || perfect.PaidPoints != 100 {
		t.Fatalf("5/5: %+v, %v", perfect, err)
	}
	if total := pending(t, engine, user); total != 100 {
		t.Errorf("paid %d in all, want exactly R = 100 (no retry bonus)", total)
	}
}

// Ten concurrent retries all scoring 5/5 pay the 40-point difference once.
func TestConcurrentRetriesPayTheDifferenceOnce(t *testing.T) {
	engine, _ := rewardEngine(t)
	c := perQuestion(t, engine, 100, 0, 5)
	user := freshUser()
	session := c.firstGrant(t, engine, user, 60, 5, 3)

	var wg sync.WaitGroup
	var mu sync.Mutex
	paid := int64(0)
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			got, err := engine.GrantTopUp(context.Background(), c.retry(user, session, 5, 5))
			if err != nil {
				t.Errorf("a concurrent retry: %v", err)
				return
			}
			mu.Lock()
			paid += got.Points
			mu.Unlock()
		}()
	}
	wg.Wait()
	if paid != 40 {
		t.Errorf("concurrent retries paid %d, want 40", paid)
	}
	if total := pending(t, engine, user); total != 100 {
		t.Errorf("paid %d in all, want 100", total)
	}
}

func TestAPerfectFirstAttemptEarnsTheBonusAndNothingToTopUp(t *testing.T) {
	engine, _ := rewardEngine(t)
	c := perQuestion(t, engine, 100, 40, 3)
	user := freshUser()
	session := c.firstGrant(t, engine, user, 140, 3, 3)
	got, err := engine.GrantTopUp(context.Background(), c.retry(user, session, 3, 3))
	if err != nil || got.Points != 0 || got.PaidPoints != 100 {
		t.Fatalf("a retry after a perfect first attempt: %+v, %v", got, err)
	}
}

func TestOnlyTheEarningSessionOfAPerQuestionCampaignTopsUp(t *testing.T) {
	engine, _ := rewardEngine(t)
	ctx := context.Background()

	old := newLiveCampaign(t, engine, 100, 40, 1_000_000)
	user := freshUser()
	session := old.firstGrant(t, engine, user, 100, 3, 2)
	if _, err := engine.GrantTopUp(ctx, old.retry(user, session, 3, 3)); !errors.Is(err, reward.ErrNotTopUpEligible) {
		t.Errorf("an older-rule campaign: %v", err)
	}

	c := perQuestion(t, engine, 100, 0, 5)
	if _, err := engine.GrantTopUp(ctx, c.retry(user, "no-first-grant", 5, 5)); !errors.Is(err, reward.ErrNotTopUpEligible) {
		t.Errorf("no first grant: %v", err)
	}
	session = c.firstGrant(t, engine, user, 20, 5, 1)
	if _, err := engine.GrantTopUp(ctx, c.retry(user, "another-session", 5, 5)); !errors.Is(err, reward.ErrNotTopUpEligible) {
		t.Errorf("another session: %v", err)
	}
	if _, err := engine.GrantTopUp(ctx, c.retry(user, session, 4, 4)); !errors.Is(err, reward.ErrNotTopUpEligible) {
		t.Errorf("fewer questions than the terms ask: %v", err)
	}
	forged := c.retry(user, session, 5, 5)
	forged.Attempt.Correct = 5
	forged.Signature = attest.SignAttempt([]byte("someone-elses-secret-of-32-bytes!!"), forged.Attempt)
	if _, err := engine.GrantTopUp(ctx, forged); !errors.Is(err, reward.ErrAttestation) {
		t.Errorf("a forged attempt: %v", err)
	}
}

// The first grant must attest exactly the frozen question count.
func TestAPerQuestionFirstGrantAttestsTheFrozenCount(t *testing.T) {
	engine, _ := rewardEngine(t)
	c := perQuestion(t, engine, 100, 0, 5)
	if _, err := engine.GrantReward(context.Background(), c.reward(freshUser(), 100, 3, 3, 3)); !errors.Is(err, reward.ErrPointsMismatch) {
		t.Errorf("3 asked against terms of 5: %v", err)
	}
}

// A replay under the same key answers the first grant even when it names a
// fresh attempt (the HTTP contract, as the fake ledger keeps it), and pays nothing more.
func TestATopUpReplayedUnderItsKeyAnswersTheFirstGrant(t *testing.T) {
	engine, _ := rewardEngine(t)
	ctx := context.Background()
	c := perQuestion(t, engine, 100, 0, 5)
	user := freshUser()
	session := c.firstGrant(t, engine, user, 20, 5, 1)

	first, err := engine.GrantTopUp(ctx, c.retry(user, session, 5, 3))
	if err != nil || first.Grant == nil || first.Points != 40 {
		t.Fatalf("3/5: %+v, %v", first, err)
	}
	again := c.retry(user, session, 5, 3)
	again.IdempotencyKey = "watch-topup:" + first.Grant.GrantID
	if _, err := engine.GrantTopUp(ctx, again); err != nil {
		t.Fatalf("a fresh key: %v", err)
	}
	replay := c.retry(user, session, 5, 3)
	replay.IdempotencyKey = again.IdempotencyKey
	got, err := engine.GrantTopUp(ctx, replay)
	if err != nil || got.Grant != nil {
		t.Fatalf("an attempt that does not improve under a key that paid nothing: %+v, %v", got, err)
	}
	keyed := c.retry(user, session, 5, 4)
	paid, err := engine.GrantTopUp(ctx, keyed)
	if err != nil || paid.Grant == nil || paid.Points != 20 {
		t.Fatalf("4/5: %+v, %v", paid, err)
	}
	sameKey := c.retry(user, session, 5, 4)
	sameKey.IdempotencyKey = keyed.IdempotencyKey
	replayed, err := engine.GrantTopUp(ctx, sameKey)
	if err != nil || replayed.Grant == nil || replayed.Grant.GrantID != paid.Grant.GrantID || replayed.Points != 20 {
		t.Fatalf("a replay under the same key with a fresh attempt: %+v, %v", replayed, err)
	}
	if total := pending(t, engine, user); total != 80 {
		t.Errorf("paid %d in all, want 80 (1/5 then best 4/5)", total)
	}
}
