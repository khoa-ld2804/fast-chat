package auth

import (
	"strings"
	"testing"
)

func TestPasswordHashAndVerify(t *testing.T) {
	hash, err := HashPassword("correct horse battery staple")
	if err != nil {
		t.Fatalf("HashPassword: %v", err)
	}
	if !strings.HasPrefix(hash, "$argon2id$v=19$m=65536,t=3,p=2$") {
		t.Fatalf("unexpected PHC prefix: %q", hash)
	}
	ok, err := VerifyPassword("correct horse battery staple", hash)
	if err != nil || !ok {
		t.Fatalf("VerifyPassword(correct) = %v, %v; want true, nil", ok, err)
	}
	ok, err = VerifyPassword("wrong password!!", hash)
	if err != nil || ok {
		t.Fatalf("VerifyPassword(wrong) = %v, %v; want false, nil", ok, err)
	}
	if _, err := VerifyPassword("x", "not-a-hash"); err == nil {
		t.Fatal("expected malformed hash error")
	}
}

func TestNewTokenFormatAndHash(t *testing.T) {
	token, hash, err := NewToken()
	if err != nil {
		t.Fatalf("NewToken: %v", err)
	}
	if !strings.HasPrefix(token, "ct1_") || len(token) != 47 {
		t.Fatalf("token %q length %d, want ct1_ prefix and 47 chars", token, len(token))
	}
	got := HashToken(token)
	if len(got) != 32 || string(got) != string(hash) {
		t.Fatalf("token hash mismatch")
	}
	other, _, _ := NewToken()
	if other == token {
		t.Fatal("two generated tokens must differ")
	}
}

func TestResetTokenPrefix(t *testing.T) {
	if resetTokenPrefix != "ctp1_" {
		t.Fatalf("resetTokenPrefix = %q, want ctp1_", resetTokenPrefix)
	}
	token, hash, err := newRawToken(resetTokenPrefix)
	if err != nil {
		t.Fatalf("newRawToken: %v", err)
	}
	if !strings.HasPrefix(token, "ctp1_") || len(token) != len("ctp1_")+43 {
		t.Fatalf("reset token %q, want ctp1_ + 43 base64url chars", token)
	}
	if string(hash) != string(HashToken(token)) {
		t.Fatal("reset token hash mismatch")
	}
	if strings.HasPrefix(token, "ctr1_") {
		t.Fatal("reset token must not use recovery-code ctr1_ prefix")
	}
}

func TestTokenFromHeader(t *testing.T) {
	token, _, _ := NewToken()
	cases := []struct {
		header string
		ok     bool
	}{
		{"Bearer " + token, true},
		{"bearer " + token, true},
		{"Basic abc", false},
		{"Bearer wrong", false},
		{"", false},
	}
	for _, tc := range cases {
		got, ok := TokenFromHeader(tc.header)
		if ok != tc.ok || (ok && got != token) {
			t.Errorf("TokenFromHeader(%q) = %q, %v; want ok=%v", tc.header, got, ok, tc.ok)
		}
	}
}

func TestValidationHelpers(t *testing.T) {
	email, ok := validEmail("  Alex@Example.COM ")
	if !ok || email != "alex@example.com" {
		t.Fatalf("validEmail = %q, %v", email, ok)
	}
	for _, bad := range []string{"", "a@b", "a@@b.com", "a b@c.com", "a@b .com"} {
		if _, ok := validEmail(bad); ok {
			t.Errorf("validEmail(%q) accepted", bad)
		}
	}
	if !validPassword("demo-password") || validPassword("short") || validPassword(strings.Repeat("x", 129)) {
		t.Fatal("validPassword boundary check failed")
	}
}
