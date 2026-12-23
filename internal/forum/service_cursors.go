package forum

// service_cursors.go owns opaque cursor encoding and decoding plus vote-value
// conversions shared across forum list and vote RPCs.

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"strings"
	"time"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

type postCursor struct {
	Score     int64  `json:"s,omitempty"`
	CreatedMs int64  `json:"c"`
	ID        string `json:"i"`
}

type commentCursor struct {
	RoomSeq int64 `json:"q"`
}

func encodeCursor(v any) string {
	raw, _ := json.Marshal(v)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeCursor(raw string, v any) error {
	if raw == "" || len(raw) > 512 {
		return errors.New("invalid cursor")
	}
	b, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(raw, "="))
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

func voteValue(v int16) chatv1.ForumVoteValue {
	switch v {
	case 1:
		return chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP
	case 2:
		return chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN
	default:
		return chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE
	}
}

func cursorTime(enabled bool, ms int64) *time.Time {
	if !enabled {
		return nil
	}
	t := time.UnixMilli(ms).UTC()
	return &t
}

func cursorScore(enabled bool, score int64) *int64 {
	if !enabled {
		return nil
	}
	return &score
}

func cursorSeq(enabled bool, seq int64) int64 {
	if !enabled {
		return 0
	}
	return seq
}
