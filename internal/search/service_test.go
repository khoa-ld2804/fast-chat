package search

import "testing"

func TestCursorRoundTrip(t *testing.T) {
	if got, err := decodeCursor(""); err != nil || got != 0 {
		t.Fatalf("empty cursor = %d, %v", got, err)
	}
	for _, offset := range []int{0, 1, 25, 1000000} {
		got, err := decodeCursor(encodeCursor(offset))
		if err != nil || got != offset {
			t.Fatalf("roundtrip %d = %d, %v", offset, got, err)
		}
	}
	for _, bad := range []string{"not-base64!", "eDox", "bzot"} {
		if _, err := decodeCursor(bad); err == nil {
			t.Fatalf("decodeCursor(%q) succeeded, want error", bad)
		}
	}
}

func TestMakeSnippetJapaneseAndRuneSafe(t *testing.T) {
	short := "東京で新しいカフェがオープンしました ☕"
	if got := makeSnippet(short, "カフェ"); got != short {
		t.Fatalf("short snippet = %q", got)
	}
	long := ""
	for i := 0; i < 80; i++ {
		long += "日本語の検索テストです。"
	}
	got := makeSnippet(long, "検索テスト")
	if got == "" || len([]rune(got)) > 230 {
		t.Fatalf("long Japanese snippet rune length = %d", len([]rune(got)))
	}
	if !contains(got, "検索テスト") {
		t.Fatalf("snippet lost match: %q", got)
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
