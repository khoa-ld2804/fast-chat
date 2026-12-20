package projects

import (
	"strings"
	"testing"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func TestRankHelpers(t *testing.T) {
	for _, v := range []int64{0, 1, 61, 62, 1024, 3584, 1 << 20} {
		enc := encodeRank(v)
		if len(enc) != rankWidth {
			t.Fatalf("encodeRank(%d) width = %d", v, len(enc))
		}
		got, ok := decodeRank(enc)
		if !ok || got != v {
			t.Fatalf("decodeRank(encodeRank(%d)) = %d, %v", v, got, ok)
		}
	}
	r, ok := computeRank(3072, 4096)
	if !ok || r <= encodeRank(3072) || r >= encodeRank(4096) {
		t.Fatalf("computeRank between = %q, %v", r, ok)
	}
	if _, ok := computeRank(10, 11); ok {
		t.Fatal("computeRank adjacent values must request rebalance")
	}
	if _, ok := computeRank(0, 1); ok {
		t.Fatal("computeRank front with no gap must request rebalance")
	}
	r, ok = computeRank(0, 0)
	if !ok || mustDecode(r) != rankSpacing {
		t.Fatalf("computeRank empty = %q, %v", r, ok)
	}
	// Full-width 16-char base62 can exceed int64; decode must reject overflow.
	if _, ok := decodeRank(strings.Repeat("z", rankWidth)); ok {
		t.Fatal("decodeRank accepted overflow")
	}
}

func TestValidationBoundaries(t *testing.T) {
	if _, ok := validProjectName("  "); ok {
		t.Error("empty project name accepted")
	}
	if name, ok := validProjectName("  " + strings.Repeat("あ", 80) + "  "); !ok || name != strings.Repeat("あ", 80) {
		t.Errorf("project name max 80 rejected")
	}
	if _, ok := validProjectName(strings.Repeat("あ", 81)); ok {
		t.Error("project name 81 accepted")
	}
	if _, ok := validProjectName("bad\nname"); ok {
		t.Error("C0 project name accepted")
	}
	if _, ok := validProjectKey("A"); ok {
		t.Error("1-char project key accepted")
	}
	for _, k := range []string{"AB", "OPS", "ABCDEF"} {
		if _, ok := validProjectKey(k); !ok {
			t.Errorf("valid key %q rejected", k)
		}
	}
	for _, k := range []string{"ops", "A B", "1AB", "ABCDEFG", "A-B"} {
		if _, ok := validProjectKey(k); ok {
			t.Errorf("invalid key %q accepted", k)
		}
	}
	if _, ok := validDescription(strings.Repeat("a", 4000)); !ok {
		t.Error("description 4000 bytes rejected")
	}
	if _, ok := validDescription(strings.Repeat("a", 4001)); ok {
		t.Error("description 4001 bytes accepted")
	}
	if _, ok := validDescription("line\n\ttab\rcr"); ok {
		t.Error("description CR accepted")
	}
	if _, ok := validDescription("line\n\ttab"); !ok {
		t.Error("description newline/tab rejected")
	}
	if d, ok := normalizeText("  x  ", maxTaskTitleRunes); !ok || d != "x" {
		t.Errorf("normalizeText = %q, %v", d, ok)
	}
	if _, ok := normalizeText(strings.Repeat("あ", 201), maxTaskTitleRunes); ok {
		t.Error("201-rune task title accepted")
	}
	if _, ok := normalizeText("bad\x00title", maxTaskTitleRunes); ok {
		t.Error("NUL title accepted")
	}
	if _, ok := validTaskDescription(strings.Repeat("a", 16385)); ok {
		t.Error("task description 16385 accepted")
	}
	if _, ok := validCommentBody(strings.Repeat("a", 4001)); ok {
		t.Error("comment 4001 accepted")
	}
	if _, ok := validCommentBody(""); ok {
		t.Error("empty comment accepted")
	}
	if _, ok := validChecklistText(strings.Repeat("a", 201)); ok {
		t.Error("checklist 201 accepted")
	}
	if _, ok := validSectionName(strings.Repeat("a", 49)); ok {
		t.Error("section name 49 accepted")
	}
	if _, ok := validLabelName(strings.Repeat("a", 25)); ok {
		t.Error("label name 25 accepted")
	}
	for _, d := range []string{"1970-01-01", "2100-12-31", "2026-02-28"} {
		if _, _, ok := parseDueDate(d); !ok {
			t.Errorf("date %q rejected", d)
		}
	}
	for _, d := range []string{"1969-12-31", "2101-01-01", "2026-02-29", "2026-2-1", "bad"} {
		if _, _, ok := parseDueDate(d); ok {
			t.Errorf("date %q accepted", d)
		}
	}
	if !validPriority(chatv1.TaskPriority_TASK_PRIORITY_NONE) || !validPriority(chatv1.TaskPriority_TASK_PRIORITY_URGENT) {
		t.Error("priority boundary rejected")
	}
	if validPriority(chatv1.TaskPriority(5)) {
		t.Error("priority 5 accepted")
	}
	if !validTone(chatv1.LabelTone_LABEL_TONE_NEUTRAL) || !validTone(chatv1.LabelTone_LABEL_TONE_DANGER) {
		t.Error("tone boundary rejected")
	}
	if validTone(chatv1.LabelTone_LABEL_TONE_UNSPECIFIED) {
		t.Error("unspecified tone accepted")
	}
	if deriveProjectKey("Design Ops") != "DESIGNO"[:6] {
		t.Errorf("deriveProjectKey = %q", deriveProjectKey("Design Ops"))
	}
	if k := disambiguateKey("ABCDEF", 1); k != "ABCDE1" {
		t.Errorf("disambiguateKey = %q", k)
	}
	if validRequestID("bad id") || !validRequestID("aZ09_-") || validRequestID(strings.Repeat("a", 65)) {
		t.Error("request id validation mismatch")
	}
	if _, ok := validExternalURL("http://example.com"); ok {
		t.Error("http URL accepted")
	}
	if _, ok := validExternalURL("https://u:p@example.com/x"); ok {
		t.Error("userinfo URL accepted")
	}
	if _, ok := validExternalURL("https://example.com/" + strings.Repeat("a", 2048)); ok {
		t.Error("oversized URL accepted")
	}
	if _, ok := validExternalURL("https://example.com/ok"); !ok {
		t.Error("valid https URL rejected")
	}
}

func TestEffectivePermsAndMentions(t *testing.T) {
	if p := effectivePerms("member", 0, visibilityPrivate); p != 0 {
		t.Errorf("implicit viewer on private project got perms %d", p)
	}
	if p := effectivePerms("member", 0, visibilityWorkspace); p != permView|permWatch {
		t.Errorf("implicit viewer perms = %d", p)
	}
	if p := effectivePerms("owner", 0, visibilityPrivate); p == 0 || p&permManage == 0 || p&permDelete == 0 {
		t.Errorf("workspace owner implicit lead perms = %d", p)
	}
	handles := extractMentionHandles("hi @Maya and @maya, email@nope @ghost_1")
	if len(handles) != 2 || handles[0] != "maya" || handles[1] != "ghost_1" {
		t.Errorf("extractMentionHandles = %v", handles)
	}
	if title := cleanMessageTitle("  hello\nworld  ", ""); title != "hello world" {
		t.Errorf("cleanMessageTitle = %q", title)
	}
	if title := cleanMessageTitle("", "file.pdf"); title != "file.pdf" {
		t.Errorf("cleanMessageTitle fallback = %q", title)
	}
	if title := cleanMessageTitle("", ""); title != "Task from message" {
		t.Errorf("cleanMessageTitle default = %q", title)
	}
}
