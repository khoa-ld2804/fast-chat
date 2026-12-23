import type { ChatApi } from "../../../core/api/types";
import { mapMessage, mapReadState, mapRoom } from "./chat-mappers";
import { rpc } from "./errors";
import { messageKindToProto, parseBigInt, roomKindToProto } from "./proto";
import { clients } from "./transport";

/* --------------------------- rooms + messages ---------------------------- */

export function createRemoteRoomsApi(): ChatApi["rooms"] {
  return {
    async listRooms(req = {}) {
      const res = await rpc(() =>
        clients().rooms.listRooms({
          pageSize: req.pageSize ?? 0,
          cursor: req.cursor ?? "",
          workspaceId: req.workspaceId ?? "",
        }),
      );
      return {
        rooms: res.rooms.map(mapRoom),
        readStates: res.readStates.map(mapReadState),
        nextCursor: res.nextCursor || undefined,
      };
    },
    async getRoom(req) {
      const res = await rpc(() =>
        clients().rooms.getRoom({ roomId: req.roomId }),
      );
      return mapRoom(res);
    },
    async createRoom(req) {
      const res = await rpc(() =>
        clients().rooms.createRoom({
          name: req.name,
          kind: roomKindToProto(req.kind),
          topic: req.topic ?? "",
          memberIds: req.memberIds ?? [],
          clientRequestId: req.clientRequestId ?? "",
          workspaceId: req.workspaceId ?? "",
        }),
      );
      return mapRoom(res);
    },
    async joinRoom(req) {
      const res = await rpc(() =>
        (
          clients().rooms as unknown as Record<
            string,
            (i: unknown) => Promise<unknown>
          >
        ).joinRoom({
          roomId: req.roomId,
          clientRequestId: req.clientRequestId ?? "",
        }),
      );
      return res as never;
    },
    async leaveRoom(req) {
      await rpc(() =>
        (
          clients().rooms as unknown as Record<
            string,
            (i: unknown) => Promise<unknown>
          >
        ).leaveRoom({
          roomId: req.roomId,
          clientRequestId: req.clientRequestId ?? "",
        }),
      );
      return {};
    },
    async markRead(req) {
      const res = await rpc(() =>
        clients().rooms.markRead({
          roomId: req.roomId,
          upToSeq: BigInt(req.upToSeq),
        }),
      );
      return mapReadState(res);
    },
    async getReadStates(req) {
      const res = await rpc(() =>
        clients().rooms.getReadStates({ roomIds: req.roomIds }),
      );
      return { readStates: res.readStates.map(mapReadState) };
    },
  };
}

export function createRemoteMessagesApi(): ChatApi["messages"] {
  return {
    async sendMessage(req) {
      const res = await rpc(() =>
        clients().messages.sendMessage({
          roomId: req.roomId,
          clientMessageId: req.clientMessageId,
          kind: messageKindToProto(req.kind ?? "text"),
          text: req.text,
          attachmentIds: req.attachmentIds ?? [],
          replyToMessageId: req.replyToMessageId ?? "",
        }),
      );
      return mapMessage(res);
    },
    async editMessage(req) {
      const res = await rpc(() =>
        clients().messages.editMessage({
          messageId: req.messageId,
          text: req.text,
          clientRequestId: req.clientRequestId ?? "",
        }),
      );
      return mapMessage(res);
    },
    async deleteMessage(req) {
      await rpc(() =>
        clients().messages.deleteMessage({
          messageId: req.messageId,
          clientRequestId: req.clientRequestId ?? "",
        }),
      );
      return {};
    },
    async getHistory(req) {
      const res = await rpc(() =>
        clients().messages.getHistory({
          roomId: req.roomId,
          afterSeq: BigInt(req.afterSeq ?? 0),
          beforeSeq: BigInt(req.beforeSeq ?? 0),
          limit: req.limit ?? 50,
        }),
      );
      return {
        messages: res.messages.map(mapMessage),
        hasMore: res.hasMore,
        firstSeq: parseBigInt(res.firstSeq),
        lastSeq: parseBigInt(res.lastSeq),
      };
    },
    async toggleMessageReaction(req) {
      const res = await rpc(() =>
        clients().messages.toggleMessageReaction({
          messageId: req.messageId,
          emoji: req.emoji,
        }),
      );
      return { message: mapMessage(res) };
    },
    async pinMessage(req) {
      const res = await rpc(() =>
        clients().messages.pinMessage({
          messageId: req.messageId,
          pinned: req.pinned,
        }),
      );
      return { message: mapMessage(res) };
    },
  };
}
