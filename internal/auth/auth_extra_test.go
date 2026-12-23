package auth

import (
	"encoding/base64"
	"encoding/hex"
	"strings"
	"testing"
	"time"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func TestTOTPRFCVectorsAndWindow(t *testing.T) {
	secret, err := decodeTOTPSecret("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ")
	if err != nil {
		t.Fatalf("decode secret: %v", err)
	}
	// RFC 6238 Appendix B (SHA1, 6-digit truncated): T=59s -> 287082.
	if got := hotp(secret, 59/30); got != "287082" {
		t.Fatalf("hotp(59s) = %s, want 287082", got)
	}
	now := time.Unix(59, 0)
	step, ok := verifyTOTP(secret, "287082", now, 0)
	if !ok || step != 1 {
		t.Fatalf("verifyTOTP current = %d, %v; want 1, true", step, ok)
	}
	// Replay of the same step is rejected.
	if _, ok := verifyTOTP(secret, "287082", now, step); ok {
		t.Fatal("replayed TOTP code accepted")
	}
	// Previous window (T-1) accepted when unused.
	later := time.Unix(300, 0) // step 10
	if _, ok := verifyTOTP(secret, hotp(secret, 9), later, 0); !ok {
		t.Fatal("T-1 window rejected")
	}
	// Next window (T+1) accepted.
	if _, ok := verifyTOTP(secret, hotp(secret, 11), later, 0); !ok {
		t.Fatal("T+1 window rejected")
	}
	// T-2 is outside the ±1 window.
	if _, ok := verifyTOTP(secret, hotp(secret, 8), later, 0); ok {
		t.Fatal("out-of-window code accepted")
	}
	// Malformed codes.
	for _, bad := range []string{"", "12345", "abcdef", "1234567"} {
		if _, ok := verifyTOTP(secret, bad, now, 0); ok {
			t.Fatalf("malformed code %q accepted", bad)
		}
	}
}

func TestSecretEncryptionRoundTrip(t *testing.T) {
	keyHex := "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
	key, err := decodeMFAKey(keyHex)
	if err != nil {
		t.Fatalf("decode hex key: %v", err)
	}
	rawKey, _ := hex.DecodeString(keyHex)
	keyB64, err := decodeMFAKey(base64.StdEncoding.EncodeToString(rawKey))
	if err != nil {
		t.Fatalf("decode base64 key: %v", err)
	}
	if string(key) != string(keyB64) {
		t.Fatal("hex and base64 keys differ")
	}
	if _, err := decodeMFAKey("not-a-key"); err == nil {
		t.Fatal("invalid key accepted")
	}
	secret := []byte("01234567890123456789")
	ct, err := encryptSecret(key, secret)
	if err != nil {
		t.Fatalf("encrypt: %v", err)
	}
	if strings.Contains(string(ct), string(secret)) {
		t.Fatal("plaintext visible in ciphertext")
	}
	pt, err := decryptSecret(key, ct)
	if err != nil || string(pt) != string(secret) {
		t.Fatalf("decrypt = %q, %v", pt, err)
	}
}

func TestRecoveryCodeFormatAndHash(t *testing.T) {
	codes, hashes, err := generateRecoveryCodes()
	if err != nil {
		t.Fatalf("generate: %v", err)
	}
	if len(codes) != 10 || len(hashes) != 10 {
		t.Fatalf("got %d codes / %d hashes", len(codes), len(hashes))
	}
	seen := map[string]bool{}
	for _, c := range codes {
		if !strings.HasPrefix(c, "ctr1_") || len(c) != len("ctr1_XXXX-XXXX-XXXX-XXXX") {
			t.Fatalf("bad recovery code format: %q", c)
		}
		if seen[c] {
			t.Fatalf("duplicate recovery code %q", c)
		}
		seen[c] = true
	}
	// Normalization: lowercase / missing dashes hash to the same value.
	a := recoveryCodeHash(codes[0])
	b := recoveryCodeHash(strings.ToLower(strings.ReplaceAll(codes[0], "-", "")))
	if string(a) != string(b) {
		t.Fatal("recovery code normalization mismatch")
	}
}

func TestDefaultAppearanceIsNotebookLight(t *testing.T) {
	a := defaultAppearance()
	if a.Palette != "notebook" || a.ThemeMode != "light" {
		t.Fatalf("defaultAppearance = %s/%s, want notebook/light", a.Palette, a.ThemeMode)
	}
	if err := validateAppearance(a); err != nil {
		t.Fatalf("default appearance invalid: %v", err)
	}
}

func TestValidateAppearance(t *testing.T) {
	base := func() *chatv1.AppearancePreferences {
		return &chatv1.AppearancePreferences{
			Palette: "discord", ThemeMode: "dark", Radius: "soft", TextDensity: 100,
			MessageLayout: "bubbles", BubbleStyleMine: "solid", BubbleStyleOther: "solid",
			FontSizeMessage: 13.5, FontSizeUi: 13.5, Language: "en", SendMode: "enter",
			ShowTimestamps: true,
		}
	}
	if err := validateAppearance(base()); err != nil {
		t.Fatalf("valid appearance rejected: %v", err)
	}
	cases := []struct {
		field string
		mut   func(a *chatv1.AppearancePreferences)
	}{
		{"palette", func(a *chatv1.AppearancePreferences) { a.Palette = "bogus" }},
		{"theme_mode", func(a *chatv1.AppearancePreferences) { a.ThemeMode = "" }},
		{"text_density", func(a *chatv1.AppearancePreferences) { a.TextDensity = 49 }},
		{"font_size_message", func(a *chatv1.AppearancePreferences) { a.FontSizeMessage = 13.55 }},
		{"font_size_ui", func(a *chatv1.AppearancePreferences) { a.FontSizeUi = 0 }},
		{"send_mode", func(a *chatv1.AppearancePreferences) { a.SendMode = "ctrl" }},
	}
	for _, tc := range cases {
		a := base()
		tc.mut(a)
		err := validateAppearance(a)
		if err == nil {
			t.Errorf("invalid %s accepted", tc.field)
			continue
		}
		info, ok := apiErrorInfo(err)
		if !ok || info.Reason != "invalid_preferences" || info.Field != tc.field {
			t.Errorf("%s: info=%v ok=%v", tc.field, info, ok)
		}
	}
}
