package attest

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Attempt is what apps/api attests about one scored retry (owner decision
// 2026-12-04). Its canonical string has its own prefix, so a completion
// signature can never verify as a retry or the other way round.
type Attempt struct {
	AttemptID    string
	SessionID    string
	UserID       string
	CampaignID   string
	TermsVersion int
	SubmittedAt  time.Time
	Asked        int
	Correct      int
}

// CanonicalAttempt is the signed string; apps/api builds the same one.
func CanonicalAttempt(a Attempt) string {
	return strings.Join([]string{
		"v2-topup", a.AttemptID, a.SessionID, a.UserID, a.CampaignID, strconv.Itoa(a.TermsVersion),
		a.SubmittedAt.UTC().Format(time.RFC3339), strconv.Itoa(a.Asked), strconv.Itoa(a.Correct),
	}, "\n")
}

// SignAttempt is the hex HMAC-SHA256 of CanonicalAttempt. For tests and Go callers.
func SignAttempt(secret []byte, a Attempt) string {
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write([]byte(CanonicalAttempt(a)))
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyAttempt checks the attempt's shape and signature, in constant time.
func VerifyAttempt(secret []byte, a Attempt, signature string) error {
	switch {
	case a.AttemptID == "" || a.SessionID == "" || a.UserID == "" || a.CampaignID == "",
		a.TermsVersion < 1, a.Asked < 1, a.Correct < 0, a.Correct > a.Asked, a.SubmittedAt.IsZero():
		return fmt.Errorf("%w: %+v", ErrShape, a)
	}
	given, err := hex.DecodeString(signature)
	if err != nil || len(given) != sha256.Size {
		return ErrInvalid
	}
	want, _ := hex.DecodeString(SignAttempt(secret, a))
	if !hmac.Equal(given, want) {
		return ErrInvalid
	}
	return nil
}
