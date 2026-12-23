// live_e2e_content_phases_test.go owns the live end-to-end phase for room
// messages, reactions, pins, forums, and documents.
package auth

import (
	"testing"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func liveE2EPhaseContent(t *testing.T, c *liveE2EClients, tokA, tokB, userBID, roomGID string) {
	t.Helper()
	ctx, roomC, msgC, forumC, docC := c.ctx, c.roomC, c.msgC, c.forumC, c.docC
	withAuth := withLiveAuth
	// Messages in UUID room: send/edit/delete/history.
	sendMsg := func(tok, roomID, text string) (*chatv1.Message, error) {
		req := connect.NewRequest(&chatv1.SendMessageRequest{
			RoomId: roomID, ClientMessageId: newUUIDv7Test(t), Kind: chatv1.MessageKind_MESSAGE_KIND_TEXT, Text: text,
		})
		withAuth(tok, req)
		resp, err := msgC.SendMessage(ctx, req)
		if err != nil {
			return nil, err
		}
		return resp.Msg, nil
	}
	msg, err := sendMsg(tokB, roomGID, "hello live")
	if err != nil || msg.Id == "" || msg.RoomSeq != 1 {
		t.Fatalf("SendMessage UUID room: %v %v", msg, err)
	}
	// Reactions: toggle on/off, validation, viewer-specific mine.
	badReact := connect.NewRequest(&chatv1.ToggleMessageReactionRequest{MessageId: msg.Id, Emoji: "ab"})
	withAuth(tokA, badReact)
	_, err = msgC.ToggleMessageReaction(ctx, badReact)
	requireReason(t, err, connect.CodeInvalidArgument, "invalid_reaction_emoji")
	addReact := connect.NewRequest(&chatv1.ToggleMessageReactionRequest{MessageId: msg.Id, Emoji: "👍"})
	withAuth(tokA, addReact)
	reacted, err := msgC.ToggleMessageReaction(ctx, addReact)
	if err != nil || len(reacted.Msg.Reactions) != 1 || reacted.Msg.Reactions[0].Emoji != "👍" ||
		reacted.Msg.Reactions[0].Count != 1 || !reacted.Msg.Reactions[0].Mine {
		t.Fatalf("ToggleMessageReaction add: %v %v", reacted, err)
	}
	// Pin: sender succeeds, repeat is a no-op, history preserves reactions + pin.
	pinReq := connect.NewRequest(&chatv1.PinMessageRequest{MessageId: msg.Id, Pinned: true})
	withAuth(tokB, pinReq)
	if pinned, err := msgC.PinMessage(ctx, pinReq); err != nil || !pinned.Msg.Pinned || len(pinned.Msg.Reactions) != 1 {
		t.Fatalf("PinMessage: %v %v", pinned, err)
	}
	if again, err := msgC.PinMessage(ctx, pinReq); err != nil || !again.Msg.Pinned {
		t.Fatalf("PinMessage no-op: %v %v", again, err)
	}
	histAReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: roomGID})
	withAuth(tokA, histAReq)
	histA, err := msgC.GetHistory(ctx, histAReq)
	if err != nil || len(histA.Msg.Messages) != 1 || !histA.Msg.Messages[0].Pinned ||
		len(histA.Msg.Messages[0].Reactions) != 1 || !histA.Msg.Messages[0].Reactions[0].Mine {
		t.Fatalf("GetHistory reactions/pin (A): %v %v", histA, err)
	}
	histBReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: roomGID})
	withAuth(tokB, histBReq)
	histB, err := msgC.GetHistory(ctx, histBReq)
	if err != nil || len(histB.Msg.Messages) != 1 || len(histB.Msg.Messages[0].Reactions) != 1 ||
		histB.Msg.Messages[0].Reactions[0].Mine {
		t.Fatalf("GetHistory reactions mine=false (B): %v %v", histB, err)
	}
	// Unpin and verify pinned cleared, then remove reaction.
	unpinReq := connect.NewRequest(&chatv1.PinMessageRequest{MessageId: msg.Id, Pinned: false})
	withAuth(tokB, unpinReq)
	if unpinned, err := msgC.PinMessage(ctx, unpinReq); err != nil || unpinned.Msg.Pinned {
		t.Fatalf("UnpinMessage: %v %v", unpinned, err)
	}
	removeReact := connect.NewRequest(&chatv1.ToggleMessageReactionRequest{MessageId: msg.Id, Emoji: "👍"})
	withAuth(tokA, removeReact)
	if removed, err := msgC.ToggleMessageReaction(ctx, removeReact); err != nil || len(removed.Msg.Reactions) != 0 {
		t.Fatalf("ToggleMessageReaction remove: %v %v", removed, err)
	}
	editReq := connect.NewRequest(&chatv1.EditMessageRequest{MessageId: msg.Id, Text: "hello edited"})
	withAuth(tokB, editReq)
	if edited, err := msgC.EditMessage(ctx, editReq); err != nil || edited.Msg.Text != "hello edited" || edited.Msg.EditedAt == nil {
		t.Fatalf("EditMessage UUID room: %v %v", edited, err)
	}
	delReq := connect.NewRequest(&chatv1.DeleteMessageRequest{MessageId: msg.Id})
	withAuth(tokB, delReq)
	if _, err := msgC.DeleteMessage(ctx, delReq); err != nil {
		t.Fatalf("DeleteMessage UUID room: %v", err)
	}
	histReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: roomGID})
	withAuth(tokB, histReq)
	hist, err := msgC.GetHistory(ctx, histReq)
	if err != nil || len(hist.Msg.Messages) != 1 || hist.Msg.Messages[0].DeletedAt == nil {
		t.Fatalf("GetHistory UUID room: %v %v", hist, err)
	}

	// --- Seeded slug room flows: messages/forum/document ---
	joinSlug := func(roomID string) {
		req := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: roomID})
		withAuth(tokA, req)
		if _, err := roomC.JoinRoom(ctx, req); err != nil {
			t.Fatalf("JoinRoom %q: %v", roomID, err)
		}
	}
	joinSlug("general")
	slugMsg, err := sendMsg(tokA, "general", "hello slug room")
	if err != nil {
		t.Fatalf("SendMessage slug room: %v", err)
	}
	slugEdit := connect.NewRequest(&chatv1.EditMessageRequest{MessageId: slugMsg.Id, Text: "slug edited"})
	withAuth(tokA, slugEdit)
	if _, err := msgC.EditMessage(ctx, slugEdit); err != nil {
		t.Fatalf("EditMessage slug room: %v", err)
	}
	slugDel := connect.NewRequest(&chatv1.DeleteMessageRequest{MessageId: slugMsg.Id})
	withAuth(tokA, slugDel)
	if _, err := msgC.DeleteMessage(ctx, slugDel); err != nil {
		t.Fatalf("DeleteMessage slug room: %v", err)
	}

	// Forum on new UUID room and seeded slug room.
	for _, roomID := range []string{roomGID, "design-review"} {
		if roomID == "design-review" {
			joinSlug(roomID)
		}
		if roomID != roomGID {
			// design-review is FORUM; the created group room is GROUP (forum post should fail there).
			postReq := connect.NewRequest(&chatv1.CreateForumPostRequest{
				RoomId: roomID, ClientPostId: newUUIDv7Test(t), Title: "Slug forum post", Body: "body", Tags: []string{"live"},
			})
			withAuth(tokA, postReq)
			post, err := forumC.CreateForumPost(ctx, postReq)
			if err != nil || post.Msg.Id == "" {
				t.Fatalf("CreateForumPost slug: %v %v", post, err)
			}
			listPosts := connect.NewRequest(&chatv1.ListForumPostsRequest{RoomId: roomID})
			withAuth(tokA, listPosts)
			if _, err := forumC.ListForumPosts(ctx, listPosts); err != nil {
				t.Fatalf("ListForumPosts slug: %v", err)
			}
			delPost := connect.NewRequest(&chatv1.DeleteForumPostRequest{PostId: post.Msg.Id})
			withAuth(tokA, delPost)
			if _, err := forumC.DeleteForumPost(ctx, delPost); err != nil {
				t.Fatalf("DeleteForumPost slug: %v", err)
			}
		}
	}
	// Create FORUM UUID room + post + comment.
	forumRoomReq := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_FORUM, Name: "Live Forum", MemberIds: []string{userBID}})
	withAuth(tokA, forumRoomReq)
	forumRoom, err := roomC.CreateRoom(ctx, forumRoomReq)
	if err != nil {
		t.Fatalf("CreateRoom FORUM: %v", err)
	}
	fpReq := connect.NewRequest(&chatv1.CreateForumPostRequest{RoomId: forumRoom.Msg.Id, ClientPostId: newUUIDv7Test(t), Title: "UUID forum post", Body: "body text"})
	withAuth(tokA, fpReq)
	fp, err := forumC.CreateForumPost(ctx, fpReq)
	if err != nil {
		t.Fatalf("CreateForumPost UUID: %v", err)
	}
	// Forum vote transitions: UP -> DOWN -> NONE with declarative no-op.
	vote := func(value chatv1.ForumVoteValue) *chatv1.ForumVoteResult {
		req := connect.NewRequest(&chatv1.SetForumVoteRequest{
			TargetType: chatv1.ForumTargetType_FORUM_TARGET_TYPE_POST,
			TargetId:   fp.Msg.Id,
			Value:      value,
		})
		withAuth(tokB, req)
		res, verr := forumC.SetForumVote(ctx, req)
		if verr != nil {
			t.Fatalf("SetForumVote(%v): %v", value, verr)
		}
		return res.Msg
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP); got.Score != 1 || got.Upvotes != 1 || got.Downvotes != 0 ||
		got.MyVote != chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP {
		t.Fatalf("vote UP = %v", got)
	}
	roomBeforeNoop := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: forumRoom.Msg.Id})
	withAuth(tokB, roomBeforeNoop)
	beforeNoop, err := roomC.GetRoom(ctx, roomBeforeNoop)
	if err != nil {
		t.Fatalf("GetRoom before vote no-op: %v", err)
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_UP); got.Score != 1 {
		t.Fatalf("vote UP no-op = %v", got)
	}
	roomAfterNoop := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: forumRoom.Msg.Id})
	withAuth(tokB, roomAfterNoop)
	afterNoop, err := roomC.GetRoom(ctx, roomAfterNoop)
	if err != nil || afterNoop.Msg.LastSeq != beforeNoop.Msg.LastSeq {
		t.Fatalf("vote no-op consumed room_seq: before=%d after=%d err=%v", beforeNoop.Msg.LastSeq, afterNoop.Msg.LastSeq, err)
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN); got.Score != -1 || got.Upvotes != 0 || got.Downvotes != 1 ||
		got.MyVote != chatv1.ForumVoteValue_FORUM_VOTE_VALUE_DOWN {
		t.Fatalf("vote DOWN = %v", got)
	}
	if got := vote(chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE); got.Score != 0 || got.Upvotes != 0 || got.Downvotes != 0 ||
		got.MyVote != chatv1.ForumVoteValue_FORUM_VOTE_VALUE_NONE {
		t.Fatalf("vote NONE = %v", got)
	}
	fcReq := connect.NewRequest(&chatv1.CreateForumCommentRequest{PostId: fp.Msg.Id, ClientCommentId: newUUIDv7Test(t), Body: "first comment"})
	withAuth(tokA, fcReq)
	if _, err := forumC.CreateForumComment(ctx, fcReq); err != nil {
		t.Fatalf("CreateForumComment UUID: %v", err)
	}
	// Message RPC on FORUM room -> room_kind_mismatch.
	if _, err := sendMsg(tokA, forumRoom.Msg.Id, "not allowed"); err == nil {
		t.Fatal("expected room_kind_mismatch")
	} else {
		requireReason(t, err, connect.CodeFailedPrecondition, "room_kind_mismatch")
	}

	// Documents on new UUID room and seeded slug room.
	docRoomReq := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DOCUMENT, Name: "Live Doc", MemberIds: []string{userBID}})
	withAuth(tokA, docRoomReq)
	docRoom, err := roomC.CreateRoom(ctx, docRoomReq)
	if err != nil {
		t.Fatalf("CreateRoom DOCUMENT: %v", err)
	}
	joinSlug("design-notes")
	for _, roomID := range []string{docRoom.Msg.Id, "design-notes"} {
		getDoc := connect.NewRequest(&chatv1.GetDocumentRequest{RoomId: roomID})
		withAuth(tokA, getDoc)
		doc, err := docC.GetDocument(ctx, getDoc)
		if err != nil {
			t.Fatalf("GetDocument %s: %v", roomID, err)
		}
		updDoc := connect.NewRequest(&chatv1.UpdateDocumentRequest{RoomId: roomID, BaseRevision: doc.Msg.Document.Revision, Title: "Updated " + roomID, BodyMarkdown: "# hello"})
		withAuth(tokA, updDoc)
		updRes, err := docC.UpdateDocument(ctx, updDoc)
		if err != nil || updRes.Msg.Document.Revision != doc.Msg.Document.Revision+1 {
			t.Fatalf("UpdateDocument %s: %v %v", roomID, updRes, err)
		}
		// Stale revision -> conflict with current_revision.
		stale := connect.NewRequest(&chatv1.UpdateDocumentRequest{RoomId: roomID, BaseRevision: doc.Msg.Document.Revision, Title: "Stale", BodyMarkdown: "x"})
		withAuth(tokA, stale)
		_, err = docC.UpdateDocument(ctx, stale)
		info := requireReason(t, err, connect.CodeFailedPrecondition, "conflict")
		if info.CurrentRevision != updRes.Msg.Document.Revision {
			t.Fatalf("document conflict revision = %d, want %d", info.CurrentRevision, updRes.Msg.Document.Revision)
		}
	}
}
