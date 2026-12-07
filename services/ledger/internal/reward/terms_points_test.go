package reward_test

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/yourtal/services/ledger/internal/reward"
)

// F96: the accuracy bonus is paid only for a perfect score, never prorated,
// so the ledger agrees with apps/api's pointsForCompletion and the terms card.
func TestTermsPointsBonusIsAllOrNothing(t *testing.T) {
	const bonusRule = "base_plus_accuracy_bonus"
	cases := []struct {
		name           string
		rule           string
		asked, correct int
		want           int64
	}{
		{"perfect score earns the whole bonus", bonusRule, 3, 3, 130},
		{"one wrong earns only the base", bonusRule, 3, 2, 100},
		{"all wrong earns the base", bonusRule, 3, 0, 100},
		{"no questions earns the base", bonusRule, 0, 0, 100},
		{"base-only terms never pay a bonus", "base_only", 3, 3, 100},
		{"per_question pays a share per answer", "per_question", 3, 1, 33},
		{"per_question pays nothing for none right", "per_question", 5, 0, 0},
		{"per_question perfect first attempt adds the bonus", "per_question", 3, 3, 130},
	}
	for _, c := range cases {
		if got := reward.TermsPoints(100, 30, c.rule, c.asked, c.correct); got != c.want {
			t.Errorf("%s: got %d, want %d", c.name, got, c.want)
		}
	}
}

// The TS/Go pairing: apps/api's pointsForCompletion and topUpPoints run the
// same vectors (packages/contracts/src/watch/reward-for-completion.test.ts),
// and the ledger refuses a grant whose points disagree.
func TestTermsPointsMatchTheSharedVectors(t *testing.T) {
	raw, err := os.ReadFile("../../../../packages/contracts/src/watch/reward-vectors.json")
	if err != nil {
		t.Fatalf("reading the shared vectors: %v", err)
	}
	var vectors struct {
		Completion []struct {
			Rule                string `json:"rule"`
			RewardPoints        int64  `json:"rewardPoints"`
			AccuracyBonusPoints int64  `json:"accuracyBonusPoints"`
			Asked, Correct      int
			Points              int64 `json:"points"`
		} `json:"completion"`
		TopUp []struct {
			RewardPoints     int64 `json:"rewardPoints"`
			QuestionCount    int   `json:"questionCount"`
			PriorBestCorrect int   `json:"priorBestCorrect"`
			Correct          int   `json:"correct"`
			Points           int64 `json:"points"`
		} `json:"topUp"`
		Uplift []struct {
			Points    int64 `json:"points"`
			UpliftBps int   `json:"upliftBps"`
			Uplifted  int64 `json:"uplifted"`
		} `json:"uplift"`
	}
	if err := json.Unmarshal(raw, &vectors); err != nil {
		t.Fatalf("parsing the shared vectors: %v", err)
	}
	if len(vectors.Completion) == 0 || len(vectors.TopUp) == 0 || len(vectors.Uplift) == 0 {
		t.Fatal("the shared vectors are empty")
	}
	for _, v := range vectors.Completion {
		if got := reward.TermsPoints(v.RewardPoints, v.AccuracyBonusPoints, v.Rule, v.Asked, v.Correct); got != v.Points {
			t.Errorf("%+v: got %d", v, got)
		}
	}
	for _, v := range vectors.Uplift {
		if got := reward.ApplyUplift(v.Points, v.UpliftBps); got != v.Uplifted {
			t.Errorf("uplift %+v: got %d", v, got)
		}
	}
	for _, v := range vectors.TopUp {
		if got := reward.TopUpPoints(v.RewardPoints, v.QuestionCount, v.PriorBestCorrect, v.Correct); got != v.Points {
			t.Errorf("%+v: got %d", v, got)
		}
	}
}

// Whatever order and number of attempts, the top-ups sum to the best
// score's share and never pass the reward.
func TestTopUpsNeverPayMoreThanTheReward(t *testing.T) {
	for _, r := range []int64{1, 7, 100, 999_999} {
		for n := 3; n <= 10; n++ {
			for seed := 0; seed < 200; seed++ {
				first := (seed * 7) % (n + 1)
				paid, best := reward.QuestionShare(r, n, first), first
				for i := 1; i < 1+seed%8; i++ {
					score := (seed*31 + i*17) % (n + 1)
					paid += reward.TopUpPoints(r, n, best, score)
					best = max(best, score)
				}
				if paid != reward.QuestionShare(r, n, best) || paid > r {
					t.Fatalf("r=%d n=%d seed=%d: paid %d, best share %d", r, n, seed, paid, reward.QuestionShare(r, n, best))
				}
			}
		}
	}
}
