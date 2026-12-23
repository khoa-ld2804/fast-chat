// live_e2e_mail_test.go owns Mailpit polling and verification/reset link
// extraction helpers for live tests.
package auth

import (
	"encoding/json"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"time"
)

func waitMailLink(t *testing.T, mailpit, to, subject string) string {
	t.Helper()
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		link := findMailLink(mailpit, to, subject)
		if link != "" {
			return link
		}
		time.Sleep(150 * time.Millisecond)
	}
	t.Fatalf("mail to %s with subject %q not found in Mailpit", to, subject)
	return ""
}

func findMailLink(mailpit, to, subject string) string {
	resp, err := http.Get(strings.TrimRight(mailpit, "/") + "/api/v1/messages?limit=100")
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var list struct {
		Messages []struct {
			ID      string `json:"ID"`
			Subject string `json:"Subject"`
			To      []struct {
				Address string `json:"Address"`
			} `json:"To"`
		} `json:"messages"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&list); err != nil {
		return ""
	}
	for _, m := range list.Messages {
		if m.Subject != subject {
			continue
		}
		match := false
		for _, rcpt := range m.To {
			if strings.EqualFold(rcpt.Address, to) {
				match = true
			}
		}
		if !match {
			continue
		}
		mresp, err := http.Get(strings.TrimRight(mailpit, "/") + "/api/v1/message/" + url.PathEscape(m.ID))
		if err != nil {
			continue
		}
		var detail struct {
			Text string `json:"Text"`
		}
		_ = json.NewDecoder(mresp.Body).Decode(&detail)
		mresp.Body.Close()
		re := regexp.MustCompile(`https?://[^\s]+#token=[A-Za-z0-9_-]+[^\s]*`)
		if u := re.FindString(detail.Text); u != "" {
			return u
		}
	}
	return ""
}

func extractHashParam(t *testing.T, link, key string) string {
	t.Helper()
	idx := strings.Index(link, "#")
	if idx < 0 {
		t.Fatalf("no fragment in %q", link)
	}
	vals, err := url.ParseQuery(link[idx+1:])
	if err != nil {
		t.Fatalf("parse fragment: %v", err)
	}
	v := vals.Get(key)
	if v == "" {
		t.Fatalf("missing %s in %q", key, link)
	}
	return v
}
