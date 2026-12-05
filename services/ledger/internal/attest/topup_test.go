package attest

import (
	"errors"
	"testing"
	"time"
)

func attempt() Attempt {
	return Attempt{AttemptID: "a1", SessionID: "s1", UserID: "u1", CampaignID: "c1", TermsVersion: 2,
		SubmittedAt: time.Date(2026, 12, 4, 10, 0, 0, 0, time.UTC), Asked: 5, Correct: 4}
}

func TestEveryAttemptFieldIsSigned(t *testing.T) {
	signature := SignAttempt(secret, attempt())
	if err := VerifyAttempt(secret, attempt(), signature); err != nil {
		t.Fatalf("the genuine attempt: %v", err)
	}
	for name, change := range map[string]func(*Attempt){
		"attempt":  func(a *Attempt) { a.AttemptID = "a2" },
		"session":  func(a *Attempt) { a.SessionID = "s2" },
		"user":     func(a *Attempt) { a.UserID = "u2" },
		"campaign": func(a *Attempt) { a.CampaignID = "c2" },
		"terms":    func(a *Attempt) { a.TermsVersion = 3 },
		"time":     func(a *Attempt) { a.SubmittedAt = a.SubmittedAt.Add(time.Second) },
		"asked":    func(a *Attempt) { a.Asked = 6 },
		"correct":  func(a *Attempt) { a.Correct = 5 },
	} {
		changed := attempt()
		change(&changed)
		if err := VerifyAttempt(secret, changed, signature); !errors.Is(err, ErrInvalid) {
			t.Errorf("a changed %s verified: %v", name, err)
		}
	}
}

// A completion's signature over the same numbers is not a retry's.
func TestACompletionSignatureIsNotAnAttemptSignature(t *testing.T) {
	a := attempt()
	c := Completion{SessionID: a.SessionID, UserID: a.UserID, CampaignID: a.CampaignID,
		TermsVersion: a.TermsVersion, CompletedAt: a.SubmittedAt, Asked: a.Asked, Correct: a.Correct}
	if err := VerifyAttempt(secret, a, Sign(secret, c)); !errors.Is(err, ErrInvalid) {
		t.Errorf("a completion signature verified as an attempt: %v", err)
	}
}

// The exact string apps/api's signTopUpAttestation must produce.
func TestCanonicalAttemptIsStable(t *testing.T) {
	want := "v2-topup\na1\ns1\nu1\nc1\n2\n2026-12-04T10:00:00Z\n5\n4"
	if got := CanonicalAttempt(attempt()); got != want {
		t.Errorf("got %q", got)
	}
	// Pinned in apps/api's reward-attestation.test.ts too.
	if got := SignAttempt(secret, attempt()); got != "30226cefcd1037ccd39b6400584333f42849512d9e14b4ad2b62b73e056f9de0" {
		t.Errorf("signature %q", got)
	}
}
