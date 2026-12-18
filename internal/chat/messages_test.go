package chat

import (
	"strings"
	"testing"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func TestValidReactionEmoji(t *testing.T) {
	valid := []string{"👍", "❤️", "👨‍👩‍👧‍👦", "🇺🇸", "1️⃣", "🏳️‍🌈"}
	for _, emoji := range valid {
		if !validReactionEmoji(emoji) {
			t.Errorf("validReactionEmoji(%q) = false, want true", emoji)
		}
	}
	invalid := []string{"", "ab", "a b", "👍🏽👎", strings.Repeat("a", 65), "\n", "x\x00y"}
	for _, emoji := range invalid {
		if validReactionEmoji(emoji) {
			t.Errorf("validReactionEmoji(%q) = true, want false", emoji)
		}
	}
}

func TestViewerNeutralMessage(t *testing.T) {
	msg := &chatv1.Message{
		Id: "m1",
		Reactions: []*chatv1.MessageReaction{
			{Emoji: "👍", Count: 2, Mine: true},
			{Emoji: "❤️", Count: 1, Mine: false},
		},
	}
	neutral := viewerNeutralMessage(msg)
	if neutral == msg {
		t.Fatal("viewerNeutralMessage must clone")
	}
	if neutral.Reactions[0].Mine || neutral.Reactions[0].Count != 2 || neutral.Reactions[0].Emoji != "👍" {
		t.Fatalf("neutral reactions = %+v", neutral.Reactions)
	}
	if !msg.Reactions[0].Mine {
		t.Fatal("original message mutated")
	}
}
