package workspace

import (
	"strings"
	"testing"
)

func TestWorkspaceValidationHelpers(t *testing.T) {
	if name, ok := normalizeWorkspaceName("  Acme  "); !ok || name != "Acme" {
		t.Errorf("normalizeWorkspaceName = %q, %v", name, ok)
	}
	for _, bad := range []string{"", "A", strings.Repeat("x", 41), "bad\nname"} {
		if _, ok := normalizeWorkspaceName(bad); ok {
			t.Errorf("normalizeWorkspaceName(%q) accepted", bad)
		}
	}
	if initials, ok := normalizeWorkspaceInitials("AL"); !ok || initials != "AL" {
		t.Errorf("initials = %q, %v", initials, ok)
	}
	if _, ok := normalizeWorkspaceInitials("ABC"); ok {
		t.Error("3-char initials accepted")
	}
	if _, ok := normalizeWorkspaceInitials("A B"); ok {
		t.Error("whitespace initials accepted")
	}
	if defaultInitials("Acme") != "A" || defaultInitials("  ") != "W" {
		t.Error("defaultInitials mismatch")
	}
	for _, tone := range []string{"accent", "success", "warning", "danger", "neutral", ""} {
		if _, ok := normalizeTone(tone); !ok {
			t.Errorf("normalizeTone(%q) rejected", tone)
		}
	}
	if _, ok := normalizeTone("neon"); ok {
		t.Error("unknown tone accepted")
	}
	if d, ok := normalizeDomain(" CHAT-Studio "); !ok || d != "chat-studio" {
		t.Errorf("normalizeDomain = %q, %v", d, ok)
	}
	for _, bad := range []string{"ab", "UP PER", "-abc", "abc-", strings.Repeat("a", 25)} {
		if _, ok := normalizeDomain(bad); ok {
			t.Errorf("normalizeDomain(%q) accepted", bad)
		}
	}
	if c, ok := normalizeInviteCode(" 7f3a-k9q2 "); !ok || c != "7F3A-K9Q2" {
		t.Errorf("normalizeInviteCode = %q, %v", c, ok)
	}
	for _, bad := range []string{"SHORT", "-ABCDEF", "ABCDEF-", strings.Repeat("A", 25), "AB CDEF"} {
		if _, ok := normalizeInviteCode(bad); ok {
			t.Errorf("normalizeInviteCode(%q) accepted", bad)
		}
	}
	for _, name := range []string{"Acme", "Acme Corp", "!!!", strings.Repeat("A", 40), "Product Studio"} {
		d := slugifyDomain(name)
		if !domainRe.MatchString(d) {
			t.Errorf("slugifyDomain(%q) = %q invalid", name, d)
		}
	}
	if got := slugifyDomain("Acme Corp"); got != "acme-corp" {
		t.Errorf("slugifyDomain = %q", got)
	}
	code := defaultInviteCode("workspace-1")
	if !inviteCodeRe.MatchString(code) {
		t.Errorf("defaultInviteCode = %q invalid", code)
	}
	if code != defaultInviteCode("workspace-1") {
		t.Error("defaultInviteCode not deterministic")
	}
	if code == defaultInviteCode("workspace-2") {
		t.Error("defaultInviteCode collision")
	}
}
