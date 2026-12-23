package forum

// service_validation.go owns input validators and UUID helpers for forum post,
// comment, and tag payloads.

import (
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
)

func validBody(body string, max int) (int, bool) {
	if len(body) > max {
		return max, false
	}
	if !utf8.ValidString(body) {
		return 0, false
	}
	for _, r := range body {
		if r == '\n' || r == '\t' {
			continue
		}
		if r < 0x20 || r == 0x7f {
			return 0, false
		}
	}
	return 0, true
}

func validTitle(raw string) (string, string) {
	title := strings.TrimSpace(raw)
	if n := utf8.RuneCountInString(title); n < 1 || n > 160 {
		return "", "post_title_too_long"
	}
	for _, r := range title {
		if r < 0x20 || r == 0x7f {
			return "", "invalid_post_title"
		}
	}
	return title, ""
}

func normalizeTags(tags []string) ([]string, bool) {
	if len(tags) > 5 {
		return nil, false
	}
	seen := make(map[string]struct{}, len(tags))
	out := make([]string, 0, len(tags))
	for _, raw := range tags {
		t := strings.TrimSpace(raw)
		if n := utf8.RuneCountInString(t); n < 1 || n > 24 {
			return nil, false
		}
		if strings.ContainsAny(t, " \t\n\r") {
			return nil, false
		}
		for _, r := range t {
			if r < 0x20 || r == 0x7f {
				return nil, false
			}
		}
		if _, dup := seen[t]; dup {
			return nil, false
		}
		seen[t] = struct{}{}
		out = append(out, t)
	}
	return out, true
}

func validUUIDv7(raw string) (string, bool) {
	id := strings.ToLower(strings.TrimSpace(raw))
	u, err := uuid.Parse(id)
	if err != nil || u.Version() != 7 || len(id) != 36 {
		return "", false
	}
	return u.String(), true
}

func newUUIDv7() string {
	if id, err := uuid.NewV7(); err == nil {
		return id.String()
	}
	return uuid.NewString()
}
