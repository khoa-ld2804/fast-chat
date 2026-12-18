package workspace

import (
	"crypto/sha256"
	"encoding/base32"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxNameRunes     = 40
	minNameRunes     = 2
	minInitialsRunes = 1
	maxInitialsRunes = 2
)

var (
	domainRe     = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,22}[a-z0-9]$`)
	inviteCodeRe = regexp.MustCompile(`^[A-Z0-9][A-Z0-9-]{4,22}[A-Z0-9]$`)
)

func validTone(tone string) bool {
	switch tone {
	case "accent", "success", "warning", "danger", "neutral":
		return true
	default:
		return false
	}
}

func normalizeWorkspaceName(raw string) (string, bool) {
	name := strings.TrimSpace(raw)
	n := utf8.RuneCountInString(name)
	if n < minNameRunes || n > maxNameRunes {
		return "", false
	}
	for _, r := range name {
		if unicode.IsControl(r) {
			return "", false
		}
	}
	return name, true
}

func normalizeWorkspaceInitials(raw string) (string, bool) {
	initials := strings.TrimSpace(raw)
	n := utf8.RuneCountInString(initials)
	if n < minInitialsRunes || n > maxInitialsRunes {
		return "", false
	}
	for _, r := range initials {
		if unicode.IsControl(r) || unicode.IsSpace(r) {
			return "", false
		}
	}
	return initials, true
}

func defaultInitials(name string) string {
	for _, r := range name {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			return strings.ToUpper(string(r))
		}
	}
	return "W"
}

func normalizeTone(raw string) (string, bool) {
	tone := strings.ToLower(strings.TrimSpace(raw))
	if tone == "" {
		return "accent", true
	}
	if !validTone(tone) {
		return "", false
	}
	return tone, true
}

func normalizeDomain(raw string) (string, bool) {
	domain := strings.ToLower(strings.TrimSpace(raw))
	if !domainRe.MatchString(domain) {
		return "", false
	}
	return domain, true
}

func normalizeInviteCode(raw string) (string, bool) {
	code := strings.ToUpper(strings.TrimSpace(raw))
	if !inviteCodeRe.MatchString(code) {
		return "", false
	}
	return code, true
}

// slugifyDomain derives a valid 3-24 char lowercase domain from a workspace name.
func slugifyDomain(name string) string {
	var b strings.Builder
	lastDash := false
	for _, r := range strings.ToLower(name) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
			lastDash = false
		default:
			if b.Len() > 0 && !lastDash {
				b.WriteByte('-')
				lastDash = true
			}
		}
	}
	slug := strings.Trim(b.String(), "-")
	if len(slug) > 24 {
		slug = strings.TrimRight(slug[:24], "-")
	}
	if slug == "" {
		return "workspace"
	}
	if len(slug) < 3 {
		slug = slug + "-ws"
	}
	return slug
}

// defaultInviteCode deterministically derives a valid invite code from an id.
func defaultInviteCode(id string) string {
	sum := sha256.Sum256([]byte("workspace-invite:" + id))
	enc := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(sum[:])
	code := enc[:8]
	return code[:4] + "-" + code[4:]
}
