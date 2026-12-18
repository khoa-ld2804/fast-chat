package attachments

import (
	"slices"
	"testing"
)

func TestBucketCORSConfig(t *testing.T) {
	origins := []string{"http://localhost:5173", "http://127.0.0.1:5173", "http://100.117.199.126:5173"}
	cfg := bucketCORSConfig(origins)
	if len(cfg.CORSRules) != 1 {
		t.Fatalf("rules = %d, want 1", len(cfg.CORSRules))
	}
	rule := cfg.CORSRules[0]
	if !slices.Equal(rule.AllowedOrigin, origins) {
		t.Fatalf("origins = %v, want %v", rule.AllowedOrigin, origins)
	}
	for _, method := range []string{"PUT", "GET", "HEAD"} {
		if !slices.Contains(rule.AllowedMethod, method) {
			t.Fatalf("methods %v missing %s", rule.AllowedMethod, method)
		}
	}
	if !slices.Contains(rule.AllowedHeader, "*") || !slices.Contains(rule.ExposeHeader, "ETag") {
		t.Fatalf("headers/expose = %v / %v", rule.AllowedHeader, rule.ExposeHeader)
	}
	if rule.MaxAgeSeconds != 600 {
		t.Fatalf("max age = %d", rule.MaxAgeSeconds)
	}
}
