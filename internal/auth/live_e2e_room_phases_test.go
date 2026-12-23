// live_e2e_room_phases_test.go owns live end-to-end phases for room creation,
// membership, DM dedupe, seeded demo accounts, and seeded slug rooms.
package auth

import (
	"testing"

	"connectrpc.com/connect"
	"github.com/google/uuid"

	chatv1 "example.com/chat/gen/go/chat/v1"
)

func liveE2EPhaseRooms(t *testing.T, c *liveE2EClients, tokA, tokB, userAID, userBID string) string {
	t.Helper()
	ctx, roomC, uniq := c.ctx, c.roomC, c.uniq
	withAuth := withLiveAuth
	// --- Rooms: CreateRoom/JoinRoom/LeaveRoom, DM dedupe, idempotency ---
	createReq := connect.NewRequest(&chatv1.CreateRoomRequest{
		Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Name: "Live Group", Topic: "testing",
		MemberIds: []string{userBID}, ClientRequestId: "live-room-" + uniq,
	})
	withAuth(tokA, createReq)
	roomG, err := roomC.CreateRoom(ctx, createReq)
	if err != nil {
		t.Fatalf("CreateRoom GROUP: %v", err)
	}
	if uuid.Validate(roomG.Msg.Id) != nil || len(roomG.Msg.Id) != 36 || roomG.Msg.OwnerId != userAID {
		t.Fatalf("bad created room: %v", roomG.Msg)
	}
	createReplay := connect.NewRequest(&chatv1.CreateRoomRequest{
		Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Name: "Live Group", Topic: "testing",
		MemberIds: []string{userBID}, ClientRequestId: "live-room-" + uniq,
	})
	withAuth(tokA, createReplay)
	roomG2, err := roomC.CreateRoom(ctx, createReplay)
	if err != nil || roomG2.Msg.Id != roomG.Msg.Id {
		t.Fatalf("CreateRoom replay: %v %v", roomG2, err)
	}
	createConflict := connect.NewRequest(&chatv1.CreateRoomRequest{
		Kind: chatv1.RoomKind_ROOM_KIND_GROUP, Name: "Different Name",
		MemberIds: []string{userBID}, ClientRequestId: "live-room-" + uniq,
	})
	withAuth(tokA, createConflict)
	_, err = roomC.CreateRoom(ctx, createConflict)
	requireReason(t, err, connect.CodeAlreadyExists, "idempotency_key_reuse")

	// User B sees the room.
	listReq := connect.NewRequest(&chatv1.ListRoomsRequest{})
	withAuth(tokB, listReq)
	roomsB, err := roomC.ListRooms(ctx, listReq)
	if err != nil {
		t.Fatalf("ListRooms B: %v", err)
	}
	found := false
	for _, r := range roomsB.Msg.Rooms {
		if r.Id == roomG.Msg.Id {
			found = true
		}
	}
	if !found {
		t.Fatal("user B does not see created room")
	}
	// Leave and rejoin; owner transfer on owner leave.
	leaveB := connect.NewRequest(&chatv1.LeaveRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, leaveB)
	if _, err := roomC.LeaveRoom(ctx, leaveB); err != nil {
		t.Fatalf("LeaveRoom B: %v", err)
	}
	getRoomB := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, getRoomB)
	_, err = roomC.GetRoom(ctx, getRoomB)
	requireReason(t, err, connect.CodeNotFound, "room_not_found")
	joinB := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, joinB)
	joinMember, err := roomC.JoinRoom(ctx, joinB)
	if err != nil || joinMember.Msg.Role != chatv1.MemberRole_MEMBER_ROLE_MEMBER {
		t.Fatalf("JoinRoom B: %v %v", joinMember, err)
	}
	// Idempotent join.
	if _, err := roomC.JoinRoom(ctx, joinB); err != nil {
		t.Fatalf("JoinRoom idempotent: %v", err)
	}
	// Owner A leaves -> ownership transfers to B.
	leaveA := connect.NewRequest(&chatv1.LeaveRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokA, leaveA)
	if _, err := roomC.LeaveRoom(ctx, leaveA); err != nil {
		t.Fatalf("LeaveRoom A: %v", err)
	}
	getRoomB2 := connect.NewRequest(&chatv1.GetRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokB, getRoomB2)
	roomAfter, err := roomC.GetRoom(ctx, getRoomB2)
	if err != nil || roomAfter.Msg.OwnerId != userBID {
		t.Fatalf("owner transfer failed: %v %v", roomAfter, err)
	}
	// Leaving when not a member is a no-op success.
	if _, err := roomC.LeaveRoom(ctx, leaveA); err != nil {
		t.Fatalf("LeaveRoom non-member: %v", err)
	}
	// Rejoin A for DM/forum/doc/message tests.
	joinA := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: roomG.Msg.Id})
	withAuth(tokA, joinA)
	if _, err := roomC.JoinRoom(ctx, joinA); err != nil {
		t.Fatalf("JoinRoom A back: %v", err)
	}

	// DM dedupe.
	dm1Req := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, MemberIds: []string{userBID}})
	withAuth(tokA, dm1Req)
	dm1, err := roomC.CreateRoom(ctx, dm1Req)
	if err != nil {
		t.Fatalf("CreateRoom DIRECT: %v", err)
	}
	dm2Req := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, MemberIds: []string{userBID}})
	withAuth(tokA, dm2Req)
	dm2, err := roomC.CreateRoom(ctx, dm2Req)
	if err != nil || dm2.Msg.Id != dm1.Msg.Id {
		t.Fatalf("DM dedupe failed: %v %v %v", dm1.Msg, dm2, err)
	}
	return roomG.Msg.Id
}

func liveE2EPhaseSeededDemo(t *testing.T, c *liveE2EClients, tokA string) {
	t.Helper()
	ctx, authC, roomC, msgC := c.ctx, c.authC, c.roomC, c.msgC
	withAuth := withLiveAuth
	// Seeded demo account login, seeded DM dedupe, seeded slug list/history.
	demoLogin, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{Email: "alex@example.com", Password: "demo-password", DeviceId: "web"}))
	if err != nil || demoLogin.Msg.GetSession() == nil {
		t.Fatalf("demo login: %v %v", demoLogin, err)
	}
	tokDemo := demoLogin.Msg.GetSession().Token
	seedDmReq := connect.NewRequest(&chatv1.CreateRoomRequest{Kind: chatv1.RoomKind_ROOM_KIND_DIRECT, MemberIds: []string{"maya"}})
	withAuth(tokDemo, seedDmReq)
	seedDm, err := roomC.CreateRoom(ctx, seedDmReq)
	if err != nil || seedDm.Msg.Id != "dm-maya" {
		t.Fatalf("seeded DM dedupe returned %v %v, want dm-maya", seedDm, err)
	}
	seedHistReq := connect.NewRequest(&chatv1.GetHistoryRequest{RoomId: "design", Limit: 10})
	withAuth(tokDemo, seedHistReq)
	if hist, err := msgC.GetHistory(ctx, seedHistReq); err != nil || len(hist.Msg.Messages) == 0 {
		t.Fatalf("GetHistory seeded room: %v %v", hist, err)
	}
	// New user cannot join a seeded direct room.
	badJoin := connect.NewRequest(&chatv1.JoinRoomRequest{RoomId: "dm-maya"})
	withAuth(tokA, badJoin)
	_, err = roomC.JoinRoom(ctx, badJoin)
	requireReason(t, err, connect.CodeNotFound, "room_not_found")
}
