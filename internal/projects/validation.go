package projects

import (
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"connectrpc.com/connect"
	"golang.org/x/text/unicode/norm"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/internal/httpx"
)

const (
	maxProjectNameRunes = 80
	maxProjectDescBytes = 4000
	maxTaskTitleRunes   = 200
	maxTaskDescBytes    = 16384
	maxCommentBytes     = 4000
	maxChecklistRunes   = 200
	maxSectionNameRunes = 48
	maxLabelNameRunes   = 24
	maxLinkURLBytes     = 2048
	maxPageLimit        = 200
	rankWidth           = 16
	rankSpacing         = int64(1024)
)

var (
	projectKeyRe = regexp.MustCompile(`^[A-Z][A-Z0-9]{1,5}$`)
	requestIDRe  = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	dateRe       = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	rankAlphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"
)

func detailError(code connect.Code, reason, msg string, apply func(*chatv1.ErrorInfo)) *connect.Error {
	err := connect.NewError(code, errors.New(msgOrDefault(msg, reason)))
	info := &chatv1.ErrorInfo{Reason: reason}
	if apply != nil {
		apply(info)
	}
	if d, derr := connect.NewErrorDetail(info); derr == nil {
		err.AddDetail(d)
	}
	return err
}

func msgOrDefault(msg, reason string) string {
	if msg == "" {
		return reason
	}
	return msg
}

func limitError(code connect.Code, reason, msg string, limit uint64) *connect.Error {
	return detailError(code, reason, msg, func(info *chatv1.ErrorInfo) { info.Limit = limit })
}

func versionConflict(current int64) *connect.Error {
	return detailError(connect.CodeFailedPrecondition, "version_conflict", "entity version conflict", func(info *chatv1.ErrorInfo) {
		info.CurrentRevision = current
	})
}

func abortConflict() *connect.Error {
	return detailError(connect.CodeAborted, "conflict", "concurrent modification conflict", func(info *chatv1.ErrorInfo) {
		info.Retryable = true
	})
}

func notFound(reason string) *connect.Error {
	return httpx.Error(connect.CodeNotFound, reason, strings.ReplaceAll(reason, "_", " "))
}

func permissionDenied() *connect.Error {
	return httpx.Error(connect.CodePermissionDenied, "project_permission_denied", "project permission denied")
}

func invalidArg(reason, msg string) *connect.Error {
	return httpx.Error(connect.CodeInvalidArgument, reason, msg)
}

func validRequestID(id string) bool { return requestIDRe.MatchString(id) }

func hasC0(s string) bool {
	for _, r := range s {
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

func hasForbiddenMarkupC0(s string) bool {
	for _, r := range s {
		if r == '\n' || r == '\t' {
			continue
		}
		if r < 0x20 || r == 0x7f {
			return true
		}
	}
	return false
}

func normalizeText(raw string, maxRunes int) (string, bool) {
	if !utf8.ValidString(raw) {
		return "", false
	}
	s := norm.NFC.String(strings.TrimSpace(raw))
	if s == "" || utf8.RuneCountInString(s) > maxRunes || hasC0(s) {
		return "", false
	}
	return s, true
}

func validProjectName(raw string) (string, bool) {
	return normalizeText(raw, maxProjectNameRunes)
}

func validProjectKey(raw string) (string, bool) {
	if raw == "" {
		return "", false
	}
	if !projectKeyRe.MatchString(raw) {
		return "", false
	}
	return raw, true
}

func validDescription(raw string) (string, bool) {
	if !utf8.ValidString(raw) || len(raw) > maxProjectDescBytes || hasForbiddenMarkupC0(raw) {
		return "", false
	}
	return raw, true
}

func validTaskDescription(raw string) (string, bool) {
	if !utf8.ValidString(raw) || len(raw) > maxTaskDescBytes || hasForbiddenMarkupC0(raw) {
		return "", false
	}
	return raw, true
}

func validCommentBody(raw string) (string, bool) {
	if !utf8.ValidString(raw) || len(raw) == 0 || len(raw) > maxCommentBytes || hasForbiddenMarkupC0(raw) {
		return "", false
	}
	return raw, true
}

func validChecklistText(raw string) (string, bool) {
	return normalizeText(raw, maxChecklistRunes)
}

func validSectionName(raw string) (string, bool) {
	return normalizeText(raw, maxSectionNameRunes)
}

func validLabelName(raw string) (string, bool) {
	return normalizeText(raw, maxLabelNameRunes)
}

func validTone(tone chatv1.LabelTone) bool {
	return tone >= chatv1.LabelTone_LABEL_TONE_NEUTRAL && tone <= chatv1.LabelTone_LABEL_TONE_DANGER
}

func validPriority(p chatv1.TaskPriority) bool {
	return p >= chatv1.TaskPriority_TASK_PRIORITY_NONE && p <= chatv1.TaskPriority_TASK_PRIORITY_URGENT
}

func validVisibility(v chatv1.ProjectVisibility) bool {
	return v == chatv1.ProjectVisibility_PROJECT_VISIBILITY_WORKSPACE || v == chatv1.ProjectVisibility_PROJECT_VISIBILITY_PRIVATE
}

func validRole(r chatv1.ProjectMemberRole) bool {
	return r >= chatv1.ProjectMemberRole_PROJECT_MEMBER_ROLE_VIEWER && r <= chatv1.ProjectMemberRole_PROJECT_MEMBER_ROLE_LEAD
}

func validSectionKind(k chatv1.SectionKind) bool {
	return k >= chatv1.SectionKind_SECTION_KIND_TODO && k <= chatv1.SectionKind_SECTION_KIND_DONE
}

func validLinkKind(k chatv1.TaskLinkKind) bool {
	return k >= chatv1.TaskLinkKind_TASK_LINK_KIND_MESSAGE && k <= chatv1.TaskLinkKind_TASK_LINK_KIND_EXTERNAL_URL
}

func parseDueDate(raw string) (string, time.Time, bool) {
	if !dateRe.MatchString(raw) {
		return "", time.Time{}, false
	}
	t, err := time.Parse("2006-01-02", raw)
	if err != nil || t.Format("2006-01-02") != raw {
		return "", time.Time{}, false
	}
	if t.Before(time.Date(1970, 1, 1, 0, 0, 0, 0, time.UTC)) || t.After(time.Date(2100, 12, 31, 0, 0, 0, 0, time.UTC)) {
		return "", time.Time{}, false
	}
	return raw, t, true
}

// deriveProjectKey builds a 2-6 char key from a project name.
func deriveProjectKey(name string) string {
	var b strings.Builder
	for _, r := range norm.NFC.String(strings.ToUpper(name)) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			if b.Len() == 6 {
				break
			}
		}
	}
	key := b.String()
	if key == "" {
		return "PRJ"
	}
	if key[0] < 'A' || key[0] > 'Z' {
		key = "P" + key
		if len(key) > 6 {
			key = key[:6]
		}
	}
	for len(key) < 2 {
		key += "X"
	}
	return key
}

// disambiguateKey appends a digit suffix while keeping 2-6 chars.
func disambiguateKey(base string, n int) string {
	suffix := fmt.Sprintf("%d", n)
	if len(base)+len(suffix) > 6 {
		base = base[:6-len(suffix)]
	}
	if len(base) == 0 || base[0] < 'A' || base[0] > 'Z' {
		base = "P" + base
		if len(base)+len(suffix) > 6 {
			base = base[:6-len(suffix)]
		}
	}
	return base + suffix
}

// ---- Lexicographic base-62 rank keys (fixed width; ordered by C collation). ----

func encodeRank(v int64) string {
	buf := make([]byte, rankWidth)
	for i := rankWidth - 1; i >= 0; i-- {
		buf[i] = rankAlphabet[v%62]
		v /= 62
	}
	return string(buf)
}

func decodeRank(s string) (int64, bool) {
	if len(s) != rankWidth {
		return 0, false
	}
	var v int64
	for i := 0; i < len(s); i++ {
		idx := strings.IndexByte(rankAlphabet, s[i])
		if idx < 0 {
			return 0, false
		}
		if v > (1<<62)/62 {
			return 0, false
		}
		v = v*62 + int64(idx)
	}
	return v, true
}

// computeRank returns a rank strictly between prev and next. prev == 0 means
// unbounded below; next == 0 means unbounded above. needRebalance is true when
// no integer bucket remains between adjacent values.
func computeRank(prev, next int64) (string, bool) {
	if prev == 0 && next == 0 {
		return encodeRank(rankSpacing), true
	}
	if next == 0 {
		return encodeRank(prev + rankSpacing), true
	}
	if prev == 0 {
		if next > 1 {
			return encodeRank(next / 2), true
		}
		return "", false
	}
	if next-prev > 1 {
		return encodeRank(prev + (next-prev)/2), true
	}
	return "", false
}

func validExternalURL(raw string) (string, bool) {
	if len(raw) == 0 || len(raw) > maxLinkURLBytes || strings.TrimSpace(raw) != raw {
		return "", false
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil {
		return "", false
	}
	return raw, true
}
