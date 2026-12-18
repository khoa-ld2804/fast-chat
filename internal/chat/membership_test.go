package chat

import (
	"strings"
	"testing"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func TestRoomValidationHelpers(t *testing.T) {
	for _, ok := range []string{"general", "design-notes", "0193a5c2-7b1e-7c3a-9f2b-1a2b3c4d5e6f", "a"} {
		if !validRoomID(ok) {
			t.Errorf("validRoomID(%q) = false", ok)
		}
	}
	for _, bad := range []string{"", "-x", "UPPER", "has space", "../x", strings.Repeat("a", 129)} {
		if validRoomID(bad) {
			t.Errorf("validRoomID(%q) = true", bad)
		}
	}
	if name, ok := validRoomName(chatv1.RoomKind_ROOM_KIND_GROUP, "  hello  "); !ok || name != "hello" {
		t.Errorf("validRoomName group = %q, %v", name, ok)
	}
	if _, ok := validRoomName(chatv1.RoomKind_ROOM_KIND_GROUP, "   "); ok {
		t.Error("empty group name accepted")
	}
	if _, ok := validRoomName(chatv1.RoomKind_ROOM_KIND_DIRECT, ""); !ok {
		t.Error("empty direct name rejected")
	}
	if _, ok := validRoomName(chatv1.RoomKind_ROOM_KIND_GROUP, "bad\nname"); ok {
		t.Error("control char in room name accepted")
	}
	if _, ok := validRoomTopic(strings.Repeat("x", 257)); ok {
		t.Error("topic over 256 code points accepted")
	}
	if directKey("maya", "alex") != "alex:maya" || directKey("alex", "maya") != "alex:maya" {
		t.Errorf("directKey mismatch: %q %q", directKey("maya", "alex"), directKey("alex", "maya"))
	}
}
