/* Remote bridge action surface: workspace/room creation and switching,
 * optimistic message send/edit/delete/reaction/pin flows, typing, read state,
 * presence refresh, and disposal. */
import type { ChatStore } from "~/core/chat/store";
import type { ChatMessage } from "~/core/chat/types";
import type { ChatApi, Message as ApiMessage } from "~/core/api/types";
import { markRoomPrefetched } from "~/lib/room-load";
import { getWorkspaceDirectory } from "~/data/workspace/directory-store";
import { loadRoomHistory, notifySearchInvalidated } from "./history";
import { newClientId } from "./mapping";
import type { ChatRemoteBridge } from "./types";

export interface BridgeActionContext {
  store: ChatStore;
  api: ChatApi;
  knownMessages: Map<string, ApiMessage>;
  isClosed(): boolean;
  markClosed(): void;
  cleanup(): void;
  syncDirectory(options?: {
    activeWorkspaceId?: string;
    resetSession?: boolean;
  }): Promise<void>;
  refreshRooms(): Promise<void>;
  applyApiMessage(
    msg: ApiMessage,
    roomId: string,
    viewerNeutral?: boolean,
  ): void;
  localMessageById(messageId: string): ChatMessage | undefined;
  markReadNow(roomId?: string): void;
  isCurrentRoom(roomId: string): boolean;
  refreshPresenceNow(roomId: string): Promise<void>;
  refreshSearchSnapshot(): void;
}

export function createBridgeActions(
  bridgeCtx: BridgeActionContext,
): ChatRemoteBridge {
  const {
    store,
    api,
    knownMessages,
    syncDirectory,
    refreshRooms,
    applyApiMessage,
    localMessageById,
    markReadNow,
    isCurrentRoom,
    refreshPresenceNow,
    refreshSearchSnapshot,
  } = bridgeCtx;
  const bridge: ChatRemoteBridge = {
    async selectWorkspace(workspaceId) {
      try {
        await getWorkspaceDirectory(api).select({ workspaceId });
        if (bridgeCtx.isClosed()) return;
        await syncDirectory({
          activeWorkspaceId: workspaceId,
          resetSession: true,
        });
        if (bridgeCtx.isClosed()) return;
        const name =
          store
            .getContext()
            .seed.workspaces.find((workspace) => workspace.id === workspaceId)
            ?.name ?? "workspace";
        store.actions.setToast(`Switched to ${name}`);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Workspace switch failed",
        );
      }
    },
    async createWorkspace(name, initials) {
      try {
        const directory = getWorkspaceDirectory(api);
        const res = await directory.create({
          name,
          ...(initials ? { initials } : {}),
        });
        if (bridgeCtx.isClosed()) return;
        await syncDirectory({
          ...(res.workspace?.id ? { activeWorkspaceId: res.workspace.id } : {}),
          resetSession: true,
        });
        if (bridgeCtx.isClosed()) return;
        store.actions.setToast(
          `Created workspace ${res.workspace?.name ?? name.trim()}`,
        );
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Workspace creation failed",
        );
      }
    },
    async createRoom(name, options = {}) {
      const kindMap: Record<string, "group" | "direct" | "forum" | "document"> =
        {
          text: "group",
          voice: "group",
          dm: "direct",
          forum: "forum",
          document: "document",
        };
      try {
        const workspaceId = store.getContext().activeWorkspaceId;
        const room = await api.rooms.createRoom({
          kind: kindMap[options.kind ?? "text"] ?? "group",
          name,
          topic: options.topic ?? "",
          memberIds: options.memberIds ?? [],
          clientRequestId: newClientId(),
          workspaceId,
        });
        if (bridgeCtx.isClosed()) return;
        getWorkspaceDirectory(api).invalidateRooms(workspaceId);
        await refreshRooms();
        if (bridgeCtx.isClosed()) return;
        markRoomPrefetched(room.id);
        store.actions.selectRoom(room.id);
        store.actions.setToast(
          options.kind === "dm" ? `Opened @${name}` : `Created #${name}`,
        );
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Room creation failed",
        );
      }
    },
    async sendMessage(roomId, text, attachment) {
      try {
        const kind = attachment
          ? attachment.kind === "image"
            ? "image"
            : "file"
          : "text";
        const msg = await api.messages.sendMessage({
          roomId,
          clientMessageId: newClientId(),
          kind,
          text,
          attachmentIds: attachment ? [attachment.id] : undefined,
        });
        if (bridgeCtx.isClosed()) return;
        applyApiMessage(msg, roomId);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Message failed to send",
        );
      }
    },
    async sendReply(parentId, text) {
      const ctx = store.getContext();
      let roomId = ctx.activeRoomId ?? "";
      for (const [rid, list] of Object.entries(ctx.messagesByRoom)) {
        if (list.some((m) => m.id === parentId)) {
          roomId = rid;
          break;
        }
      }
      if (!roomId) return;
      try {
        const msg = await api.messages.sendMessage({
          roomId,
          clientMessageId: newClientId(),
          kind: "text",
          text,
          replyToMessageId: parentId,
        });
        if (bridgeCtx.isClosed()) return;
        applyApiMessage(msg, roomId);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Reply failed to send",
        );
      }
    },
    async editMessage(messageId, text) {
      try {
        const msg = await api.messages.editMessage({
          messageId,
          text,
          clientRequestId: newClientId(),
        });
        if (bridgeCtx.isClosed()) return;
        applyApiMessage(msg, msg.roomId);
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Edit failed",
        );
      }
    },
    async deleteMessage(messageId) {
      try {
        await api.messages.deleteMessage({
          messageId,
          clientRequestId: newClientId(),
        });
        if (bridgeCtx.isClosed()) return;
        store.actions.deleteRemoteMessage("", messageId);
        const prev = knownMessages.get(messageId);
        if (prev) {
          knownMessages.set(messageId, {
            ...prev,
            deletedAt: new Date().toISOString(),
          });
          refreshSearchSnapshot();
          notifySearchInvalidated();
        }
      } catch (error) {
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Delete failed",
        );
      }
    },
    async toggleReaction(messageId, emoji) {
      if (!localMessageById(messageId)) return;
      // Optimistic local toggle; the RPC response is authoritative.
      store.actions.toggleReaction(messageId, emoji);
      try {
        const res = await api.messages.toggleMessageReaction({
          messageId,
          emoji,
        });
        if (bridgeCtx.isClosed()) return;
        applyApiMessage(res.message, res.message.roomId);
      } catch (error) {
        if (bridgeCtx.isClosed()) return;
        if (localMessageById(messageId))
          store.actions.toggleReaction(messageId, emoji);
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Reaction failed",
        );
      }
    },
    async togglePin(messageId) {
      const local = localMessageById(messageId);
      if (!local) return;
      store.actions.togglePin(messageId);
      const pinned = !local.pinned;
      try {
        const res = await api.messages.pinMessage({ messageId, pinned });
        if (bridgeCtx.isClosed()) return;
        applyApiMessage(res.message, res.message.roomId);
      } catch (error) {
        if (bridgeCtx.isClosed()) return;
        if (localMessageById(messageId)) store.actions.togglePin(messageId);
        store.actions.setToast(
          error instanceof Error && error.message
            ? error.message
            : "Pin failed",
        );
      }
    },
    async sendTyping(roomId, typing) {
      try {
        await api.realtime.sendTyping({ roomId, typing });
      } catch {
        /* typing is best-effort */
      }
    },
    markRead(roomId) {
      markReadNow(roomId);
    },
    async selectRoom(roomId) {
      const target = roomId.trim();
      if (!target) return;
      const loaded = await loadRoomHistory(store, api, target, {
        isCancelled: () => bridgeCtx.isClosed(),
      });
      if (bridgeCtx.isClosed() || !isCurrentRoom(target)) return;
      if (loaded) {
        markReadNow(target);
        notifySearchInvalidated();
      }
      await refreshPresenceNow(target);
    },
    async refreshPresence(roomId) {
      if (!isCurrentRoom(roomId)) return;
      await refreshPresenceNow(roomId);
    },
    dispose() {
      if (bridgeCtx.isClosed()) return;
      bridgeCtx.markClosed();
      bridgeCtx.cleanup();
    },
  };
  return bridge;
}
