package chat

import (
	"encoding/base64"
	"strings"
	"testing"
	"time"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func TestRoomCursorRoundTripAndValidation(t *testing.T) {
	at := time.Date(2026, 12, 19, 4, 0, 1, 123456000, time.UTC)
	raw := encodeRoomCursor(at, "load-room-0001")
	if len(raw) > maxCursorLen || strings.Contains(raw, "load-room") {
		t.Fatalf("cursor not opaque: %q", raw)
	}
	cur, err := decodeRoomCursor(raw)
	if err != nil {
		t.Fatalf("decode: %v", err)
	}
	if cur.Version != 1 || cur.ActivityAtUs != at.UnixMicro() || cur.ID != "load-room-0001" {
		t.Fatalf("cursor = %+v", cur)
	}
	unsigned := func(payload string) string {
		return base64.RawURLEncoding.EncodeToString([]byte(payload)) + "." +
			base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	}
	tampered := []byte(raw)
	tampered[len(tampered)/2] ^= 1
	for _, bad := range []string{
		"not-base64!", "no-dot", raw + "x", string(tampered),
		unsigned(`{"v":2,"at":1,"id":"room-1"}`),
		unsigned(`{"v":1,"at":1,"id":"room-1","x":1}`),
		unsigned(`{"v":1,"at":1,"id":"room-1"}{}`),
		unsigned(`{"v":1,"at":0,"id":"room-1"}`),
		unsigned(`{"v":1,"at":1,"id":"BAD ID"}`),
		strings.Repeat("a", maxCursorLen+1),
	} {
		if _, err := decodeRoomCursor(bad); err == nil {
			t.Errorf("decodeRoomCursor(%q) succeeded", bad)
		}
	}
}

func TestMessageRoomKinds(t *testing.T) {
	for _, kind := range []chatv1.RoomKind{chatv1.RoomKind_ROOM_KIND_GROUP, chatv1.RoomKind_ROOM_KIND_DIRECT} {
		if !isMessageRoomKind(kind) {
			t.Errorf("isMessageRoomKind(%v) = false", kind)
		}
	}
	for _, kind := range []chatv1.RoomKind{chatv1.RoomKind_ROOM_KIND_UNSPECIFIED, chatv1.RoomKind_ROOM_KIND_FORUM, chatv1.RoomKind_ROOM_KIND_DOCUMENT} {
		if isMessageRoomKind(kind) {
			t.Errorf("isMessageRoomKind(%v) = true", kind)
		}
	}
}
