package seed

import (
	"testing"
	"time"
)

func mustParse(t *testing.T, raw string) time.Time {
	t.Helper()
	ts, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		t.Fatalf("bad seed timestamp %q: %v", raw, err)
	}
	return ts
}

func TestSeedDataIntegrity(t *testing.T) {
	users := map[string]bool{}
	for _, u := range seedUsers {
		if users[u.ID] {
			t.Fatalf("duplicate user id %q", u.ID)
		}
		users[u.ID] = true
	}
	if !users["alex"] {
		t.Fatal("demo user alex missing from seed")
	}

	rooms := map[string]seedRoom{}
	for _, r := range seedRooms {
		if _, dup := rooms[r.ID]; dup {
			t.Fatalf("duplicate room id %q", r.ID)
		}
		rooms[r.ID] = r
		if !users[r.Owner] {
			t.Errorf("room %s owner %q not a seed user", r.ID, r.Owner)
		}
		for _, m := range r.Members {
			if !users[m] {
				t.Errorf("room %s member %q not a seed user", r.ID, m)
			}
		}
		if r.Kind.String() == "ROOM_KIND_UNSPECIFIED" {
			t.Errorf("room %s has unspecified kind", r.ID)
		}
		mustParse(t, r.LastActivity)
	}

	messages := map[string]seedMessage{}
	lastSeq := map[string]int64{}
	for _, m := range seedMessages {
		if _, dup := messages[m.ID]; dup {
			t.Fatalf("duplicate message id %q", m.ID)
		}
		messages[m.ID] = m
		room, ok := rooms[m.Room]
		if !ok {
			t.Errorf("message %s references unknown room %q", m.ID, m.Room)
		} else if room.Kind != 1 && room.Kind != 2 {
			t.Errorf("message %s in non-message room kind %s", m.ID, room.Kind)
		}
		if !users[m.Author] {
			t.Errorf("message %s author %q missing", m.ID, m.Author)
		}
		created := mustParse(t, m.At)
		if m.EditedAt != "" && mustParse(t, m.EditedAt).Before(created) {
			t.Errorf("message %s edited before created", m.ID)
		}
		lastSeq[m.Room]++
	}
	for _, m := range seedMessages {
		if m.ReplyTo == "" {
			continue
		}
		target, ok := messages[m.ReplyTo]
		if !ok || target.Room != m.Room {
			t.Errorf("message %s reply target %q invalid", m.ID, m.ReplyTo)
		}
	}

	posts := map[string]bool{}
	for _, p := range seedForumPosts {
		if posts[p.ID] {
			t.Fatalf("duplicate post id %q", p.ID)
		}
		posts[p.ID] = true
		if rooms[p.Room].Kind.String() != "ROOM_KIND_FORUM" {
			t.Errorf("post %s not in forum room", p.ID)
		}
		if !users[p.Author] {
			t.Errorf("post %s author %q missing", p.ID, p.Author)
		}
		mustParse(t, p.At)
	}
	comments := map[string]seedForumComment{}
	for _, c := range seedForumComments {
		if _, dup := comments[c.ID]; dup {
			t.Fatalf("duplicate comment id %q", c.ID)
		}
		comments[c.ID] = c
		if !posts[c.Post] {
			t.Errorf("comment %s references unknown post %q", c.ID, c.Post)
		}
		if c.Parent != "" {
			parent, ok := comments[c.Parent]
			if !ok || parent.Post != c.Post || parent.Depth+1 != c.Depth {
				t.Errorf("comment %s parent %q invalid", c.ID, c.Parent)
			}
		}
		if !users[c.Author] {
			t.Errorf("comment %s author %q missing", c.ID, c.Author)
		}
		mustParse(t, c.At)
	}
	if seedDocumentTitle == "" || len(seedDocumentBody) > 100_000 {
		t.Fatalf("document body too large: %d", len(seedDocumentBody))
	}
}
