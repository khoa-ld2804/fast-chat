// live_e2e_oidc_browser_test.go owns browser-style OIDC dev login and
// redirect-following helpers for live tests.
package auth

import (
	"context"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"strings"
	"testing"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
)

func oidcDevLogin(t *testing.T, base string, authC chatv1connect.AuthServiceClient) *chatv1.SessionGrant {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	noRedirect := &http.Client{
		Jar:     jar,
		Timeout: 10 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	start := strings.TrimRight(base, "/") + "/auth/oidc/dev/start?intent=login&redirect_uri=/auth/callback"
	resp, err := noRedirect.Get(start)
	if err != nil {
		t.Fatalf("OIDC start: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("OIDC start status = %d", resp.StatusCode)
	}
	loc := resp.Header.Get("Location")
	if !strings.Contains(loc, "/auth/oidc/dev/authorize") {
		t.Fatalf("unexpected authorize redirect: %q", loc)
	}
	resp, err = noRedirect.Get(loc)
	if err != nil {
		t.Fatalf("OIDC authorize: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("OIDC authorize status = %d", resp.StatusCode)
	}
	loc = resp.Header.Get("Location")
	resp, err = noRedirect.Get(loc)
	if err != nil {
		t.Fatalf("OIDC callback: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusFound {
		t.Fatalf("OIDC callback status = %d", resp.StatusCode)
	}
	final := resp.Header.Get("Location")
	idx := strings.Index(final, "#")
	if idx < 0 {
		t.Fatalf("no fragment in OIDC redirect %q", final)
	}
	vals, _ := url.ParseQuery(final[idx+1:])
	code := vals.Get("code")
	if code == "" {
		t.Fatalf("no code in OIDC redirect %q", final)
	}
	ex, err := authC.ExchangeAuthCode(context.Background(), connect.NewRequest(&chatv1.ExchangeAuthCodeRequest{
		Code: code, DeviceId: "web", DeviceName: "OIDC Browser",
	}))
	if err != nil {
		t.Fatalf("ExchangeAuthCode: %v", err)
	}
	if ex.Msg.GetSession() == nil {
		t.Fatalf("ExchangeAuthCode returned no session: %v", ex.Msg)
	}
	// Reusing code fails.
	_, err = authC.ExchangeAuthCode(context.Background(), connect.NewRequest(&chatv1.ExchangeAuthCodeRequest{Code: code, DeviceId: "web"}))
	requireReason(t, err, connect.CodeUnauthenticated, "invalid_grant")
	return ex.Msg.GetSession()
}

func followNoRedirect(t *testing.T, startURL string) string {
	t.Helper()
	jar, _ := cookiejar.New(nil)
	client := &http.Client{
		Jar:     jar,
		Timeout: 10 * time.Second,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	current := startURL
	for i := 0; i < 6; i++ {
		resp, err := client.Get(current)
		if err != nil {
			t.Fatalf("GET %s: %v", current, err)
		}
		resp.Body.Close()
		if resp.StatusCode < 300 || resp.StatusCode >= 400 {
			t.Fatalf("GET %s status = %d", current, resp.StatusCode)
		}
		loc := resp.Header.Get("Location")
		if loc == "" {
			t.Fatalf("missing Location from %s", current)
		}
		if strings.HasPrefix(loc, "http://localhost:5173") {
			return loc
		}
		if strings.HasPrefix(loc, "/") {
			u, _ := url.Parse(current)
			loc = u.Scheme + "://" + u.Host + loc
		}
		current = loc
	}
	t.Fatal("too many redirects")
	return ""
}
