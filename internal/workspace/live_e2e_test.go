package workspace

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"testing"
	"time"

	"connectrpc.com/connect"

	chatv1 "example.com/chat/gen/go/chat/v1"
	"example.com/chat/gen/go/chat/v1/chatv1connect"
)

// TestWorkspaceLiveE2E exercises the workspace service against a running core
// (seeded demo users). Enable with LIVE_CORE_URL=http://127.0.0.1:58080.
func TestWorkspaceLiveE2E(t *testing.T) {
	base := os.Getenv("LIVE_CORE_URL")
	if base == "" {
		t.Skip("LIVE_CORE_URL not set")
	}
	httpClient := &http.Client{Timeout: 10 * time.Second}
	authC := chatv1connect.NewAuthServiceClient(httpClient, base)
	wsC := chatv1connect.NewWorkspaceServiceClient(httpClient, base)
	roomC := chatv1connect.NewRoomServiceClient(httpClient, base)
	ctx := context.Background()

	login := func(email string) string {
		resp, err := authC.LoginEmail(ctx, connect.NewRequest(&chatv1.LoginEmailRequest{
			Email: email, Password: "demo-password", DeviceId: "web", DeviceName: "Test Browser",
		}))
		if err != nil {
			t.Fatalf("login %s: %v", email, err)
		}
		tok := resp.Msg.GetSession().GetToken()
		if tok == "" {
			t.Fatalf("login %s: empty token", email)
		}
		return tok
	}
	with := func(tok string, req interface{ Header() http.Header }) {
		req.Header().Set("Authorization", "Bearer "+tok)
	}
	requireCode := func(err error, code connect.Code) {
		t.Helper()
		if err == nil {
			t.Fatalf("expected error %v, got nil", code)
		}
		var ce *connect.Error
		if !errors.As(err, &ce) || ce.Code() != code {
			t.Fatalf("error = %v, want code %v", err, code)
		}
	}

	tokAlex := login("alex@example.com")
	tokMaya := login("maya@example.com")
	uniq := fmt.Sprintf("%d", time.Now().UnixNano()%1_000_000)
	domain := "acme-" + uniq
	invite := "ACME-" + uniq

	// Seeded workspaces are visible to both users.
	listReq := connect.NewRequest(&chatv1.ListWorkspacesRequest{})
	with(tokAlex, listReq)
	listResp, err := wsC.ListWorkspaces(ctx, listReq)
	if err != nil {
		t.Fatalf("ListWorkspaces alex: %v", err)
	}
	seen := map[string]*chatv1.Workspace{}
	for _, w := range listResp.Msg.Workspaces {
		seen[w.Id] = w
	}
	for _, id := range []string{"chat", "studio"} {
		if seen[id] == nil {
			t.Fatalf("seeded workspace %q missing for alex: %v", id, listResp.Msg.Workspaces)
		}
	}
	if seen["chat"].Name != "Chat" || seen["studio"].Name != "Studio" {
		t.Fatalf("unexpected seeded names: chat=%q studio=%q", seen["chat"].Name, seen["studio"].Name)
	}
	if seen["chat"].Role != "owner" || seen["chat"].MemberCount == 0 {
		t.Fatalf("unexpected seeded chat workspace: %v", seen["chat"])
	}

	// Create Acme: workspace + general channel.
	createReq := connect.NewRequest(&chatv1.CreateWorkspaceRequest{Name: "Acme"})
	with(tokAlex, createReq)
	createResp, err := wsC.CreateWorkspace(ctx, createReq)
	if err != nil {
		t.Fatalf("CreateWorkspace: %v", err)
	}
	ws := createResp.Msg.Workspace
	if ws == nil || ws.Id == "" || ws.Name != "Acme" || ws.Role != "owner" || ws.MemberCount != 1 {
		t.Fatalf("unexpected created workspace: %v", ws)
	}
	gen := createResp.Msg.GeneralChannel
	if gen == nil || gen.Name != "general" || gen.WorkspaceId != ws.Id || gen.Kind != chatv1.RoomKind_ROOM_KIND_GROUP {
		t.Fatalf("unexpected general channel: %v", gen)
	}

	// Non-owner/non-member Maya denied get/update and does not see Acme.
	mayaListReq := connect.NewRequest(&chatv1.ListWorkspacesRequest{})
	with(tokMaya, mayaListReq)
	mayaList, err := wsC.ListWorkspaces(ctx, mayaListReq)
	if err != nil {
		t.Fatalf("ListWorkspaces maya: %v", err)
	}
	for _, w := range mayaList.Msg.Workspaces {
		if w.Id == ws.Id {
			t.Fatalf("maya sees unshared workspace Acme")
		}
	}
	mayaGetReq := connect.NewRequest(&chatv1.GetWorkspaceRequest{WorkspaceId: ws.Id})
	with(tokMaya, mayaGetReq)
	_, err = wsC.GetWorkspace(ctx, mayaGetReq)
	requireCode(err, connect.CodeNotFound)

	// Maya is a plain member of seeded Studio: member (non-admin) updates denied.
	mayaStudioReq := connect.NewRequest(&chatv1.UpdateWorkspaceGeneralRequest{WorkspaceId: "studio", Name: "Hijack"})
	with(tokMaya, mayaStudioReq)
	_, err = wsC.UpdateWorkspaceGeneral(ctx, mayaStudioReq)
	requireCode(err, connect.CodePermissionDenied)

	// Owner updates general settings; persisted and returned by Get.
	updReq := connect.NewRequest(&chatv1.UpdateWorkspaceGeneralRequest{
		WorkspaceId: ws.Id,
		Name:        "Acme Labs",
		Initials:    "AL",
		Tone:        "warning",
		Domain:      domain,
		InviteCode:  invite,
	})
	with(tokAlex, updReq)
	updResp, err := wsC.UpdateWorkspaceGeneral(ctx, updReq)
	if err != nil {
		t.Fatalf("UpdateWorkspaceGeneral: %v", err)
	}
	got := updResp.Msg.Workspace
	if got.Name != "Acme Labs" || got.Initials != "AL" || got.Tone != "warning" || got.Domain != domain || got.InviteCode != invite {
		t.Fatalf("unexpected updated workspace: %v", got)
	}
	getReq := connect.NewRequest(&chatv1.GetWorkspaceRequest{WorkspaceId: ws.Id})
	with(tokAlex, getReq)
	getResp, err := wsC.GetWorkspace(ctx, getReq)
	if err != nil {
		t.Fatalf("GetWorkspace: %v", err)
	}
	if getResp.Msg.Name != "Acme Labs" || getResp.Msg.Domain != domain || getResp.Msg.InviteCode != invite || getResp.Msg.Initials != "AL" {
		t.Fatalf("GetWorkspace not persisted: %v", getResp.Msg)
	}

	// SelectWorkspace persists active workspace.
	selReq := connect.NewRequest(&chatv1.SelectWorkspaceRequest{WorkspaceId: ws.Id})
	with(tokAlex, selReq)
	if _, err := wsC.SelectWorkspace(ctx, selReq); err != nil {
		t.Fatalf("SelectWorkspace: %v", err)
	}
	activeReq := connect.NewRequest(&chatv1.ListWorkspacesRequest{})
	with(tokAlex, activeReq)
	activeResp, err := wsC.ListWorkspaces(ctx, activeReq)
	if err != nil {
		t.Fatalf("ListWorkspaces active: %v", err)
	}
	if activeResp.Msg.ActiveWorkspaceId != ws.Id {
		t.Fatalf("active workspace = %q, want %q", activeResp.Msg.ActiveWorkspaceId, ws.Id)
	}

	// CreateRoom with workspace_id places the room in Acme.
	roomName := "release-notes-" + uniq
	crReq := connect.NewRequest(&chatv1.CreateRoomRequest{
		Kind:        chatv1.RoomKind_ROOM_KIND_GROUP,
		Name:        roomName,
		Topic:       "Release notes",
		WorkspaceId: ws.Id,
	})
	with(tokAlex, crReq)
	crResp, err := roomC.CreateRoom(ctx, crReq)
	if err != nil {
		t.Fatalf("CreateRoom: %v", err)
	}
	if crResp.Msg.WorkspaceId != ws.Id || crResp.Msg.Name != roomName {
		t.Fatalf("created room workspace = %q, want %q", crResp.Msg.WorkspaceId, ws.Id)
	}
	createdRoomID := crResp.Msg.Id

	// ListRooms filter: Acme has general + created room, Chat keeps seeded rooms, Studio separate.
	listRooms := func(workspaceID string) []*chatv1.Room {
		req := connect.NewRequest(&chatv1.ListRoomsRequest{WorkspaceId: workspaceID})
		with(tokAlex, req)
		resp, err := roomC.ListRooms(ctx, req)
		if err != nil {
			t.Fatalf("ListRooms(%q): %v", workspaceID, err)
		}
		return resp.Msg.Rooms
	}
	acmeRooms := listRooms(ws.Id)
	acmeIDs := map[string]bool{}
	for _, r := range acmeRooms {
		if r.WorkspaceId != ws.Id {
			t.Fatalf("room %s workspace = %q, want %q", r.Id, r.WorkspaceId, ws.Id)
		}
		acmeIDs[r.Id] = true
	}
	if !acmeIDs[gen.Id] || !acmeIDs[createdRoomID] || len(acmeRooms) != 2 {
		t.Fatalf("Acme rooms = %v, want general %s + %s", acmeIDs, gen.Id, createdRoomID)
	}
	chatRooms := listRooms("chat")
	chatIDs := map[string]bool{}
	for _, r := range chatRooms {
		chatIDs[r.Id] = true
	}
	for _, id := range []string{"announcements", "general", "design", "welcome"} {
		if !chatIDs[id] {
			t.Fatalf("seeded Chat room %q missing (got %v)", id, chatIDs)
		}
	}
	if chatIDs[createdRoomID] {
		t.Fatalf("Acme room leaked into Chat filter")
	}
	studioRooms := listRooms("studio")
	studioIDs := map[string]bool{}
	for _, r := range studioRooms {
		studioIDs[r.Id] = true
	}
	if studioIDs[createdRoomID] || !studioIDs["studio-general"] {
		t.Fatalf("Studio rooms unexpected: %v", studioIDs)
	}

	// DeleteWorkspace: non-owner denied, owner succeeds.
	mayaDelReq := connect.NewRequest(&chatv1.DeleteWorkspaceRequest{WorkspaceId: ws.Id})
	with(tokMaya, mayaDelReq)
	_, err = wsC.DeleteWorkspace(ctx, mayaDelReq)
	requireCode(err, connect.CodePermissionDenied)
	mayaDelStudio := connect.NewRequest(&chatv1.DeleteWorkspaceRequest{WorkspaceId: "studio"})
	with(tokMaya, mayaDelStudio)
	_, err = wsC.DeleteWorkspace(ctx, mayaDelStudio)
	requireCode(err, connect.CodePermissionDenied)

	delReq := connect.NewRequest(&chatv1.DeleteWorkspaceRequest{WorkspaceId: ws.Id})
	with(tokAlex, delReq)
	delResp, err := wsC.DeleteWorkspace(ctx, delReq)
	if err != nil {
		t.Fatalf("DeleteWorkspace owner: %v", err)
	}
	if delResp.Msg.ActiveWorkspaceId == "" || delResp.Msg.ActiveWorkspaceId == ws.Id {
		t.Fatalf("unexpected fallback active workspace: %q", delResp.Msg.ActiveWorkspaceId)
	}
	getAfter := connect.NewRequest(&chatv1.GetWorkspaceRequest{WorkspaceId: ws.Id})
	with(tokAlex, getAfter)
	_, err = wsC.GetWorkspace(ctx, getAfter)
	requireCode(err, connect.CodeNotFound)
	if rooms := listRooms(ws.Id); len(rooms) != 0 {
		t.Fatalf("deleted workspace still has rooms in filter: %d", len(rooms))
	}
}
