import { apiErrors } from "../../../core/api/index.ts";
import {
  makeSnippet,
  plainTextFromMarkdown,
  tokenizeQuery,
} from "../../../core/search/text.ts";
import type {
  Attachment,
  DeleteMessageRequest,
  EditMessageRequest,
  EmptyResponse,
  GetHistoryRequest,
  GetHistoryResponse,
  Message,
  PinMessageRequest,
  PinMessageResponse,
  Room,
  SearchMessagesRequest,
  SearchMessagesResponse,
  SendMessageRequest,
  ToggleMessageReactionRequest,
  ToggleMessageReactionResponse,
} from "../../../core/api/types.ts";
import {
  decodeSearchCursor,
  encodeSearchCursor,
  searchScoreText,
} from "./search-helpers.ts";
import { clone, iso, utf8 } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const messageMethods = {
  /* ---------------- MessageService ---------------- */

  findMessage(messageId: string): { message: Message; room: Room } {
    for (const room of this.state.rooms) {
      const message = (this.state.messages[room.id] ?? []).find(
        (m) => m.id === messageId,
      );
      if (message) return { message, room };
    }
    throw apiErrors.notFound("Message not found");
  },

  async sendMessage(req: SendMessageRequest): Promise<Message> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    const clientMessageId = (req.clientMessageId ?? "").trim();
    if (!clientMessageId) {
      throw apiErrors.invalidArgument(
        "clientMessageId is required",
        "clientMessageId",
      );
    }
    const list = this.state.messages[room.id] ?? [];
    const existing = list.find(
      (message) => message.clientMessageId === clientMessageId,
    );
    if (existing) return clone(existing);
    const text = req.text ?? "";
    const attachmentIds = req.attachmentIds ?? [];
    if (!text.trim() && attachmentIds.length === 0) {
      throw apiErrors.invalidArgument(
        "Message text or attachment is required",
        "text",
      );
    }
    if (utf8(text) > 16_000)
      throw apiErrors.invalidArgument("Message is too long", "text");
    const kind = req.kind ?? "text";
    if (kind === "system")
      throw apiErrors.permissionDenied("System messages are server-generated");
    if (req.replyToMessageId) {
      const target = list.find(
        (message) => message.id === req.replyToMessageId,
      );
      if (!target || target.deletedAt) {
        throw apiErrors.notFound("Reply target not found");
      }
    }
    const attachments: Attachment[] = [];
    for (const attachmentId of attachmentIds) {
      const upload = this.state.uploads[attachmentId];
      if (!upload || upload.userId !== userId) {
        throw apiErrors.notFound("Attachment not found");
      }
      if (upload.attachment.status !== "ready") {
        throw apiErrors.invalidArgument(
          "Attachment upload is not complete",
          "attachmentIds",
        );
      }
      attachments.push(clone(upload.attachment));
    }
    const seq = this.nextRoomSeq(room);
    const message: Message = {
      id: this.nextId("m"),
      roomId: room.id,
      roomSeq: seq,
      senderId: userId,
      clientMessageId,
      kind,
      text,
      attachments,
      ...(req.replyToMessageId
        ? { replyToMessageId: req.replyToMessageId }
        : {}),
      createdAt: iso(this.nowMs()),
    };
    this.state.messages[room.id] = [...list, message];
    this.publishRoom(room.id, {
      type: "message_created",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return clone(message);
  },

  async editMessage(req: EditMessageRequest): Promise<Message> {
    await this.arrive();
    const userId = this.requireUserId();
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) throw apiErrors.notFound("Message not found");
    if (message.senderId !== userId)
      throw apiErrors.permissionDenied("Only the author can edit");
    const text = req.text ?? "";
    if (!text.trim())
      throw apiErrors.invalidArgument("Message text is required", "text");
    if (utf8(text) > 16_000)
      throw apiErrors.invalidArgument("Message is too long", "text");
    if (message.text === text) return clone(message);
    message.text = text;
    message.editedAt = iso(this.nowMs());
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return clone(message);
  },

  async deleteMessage(req: DeleteMessageRequest): Promise<EmptyResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) return {};
    if (message.senderId !== userId && !this.canModerate(room.id, userId)) {
      throw apiErrors.permissionDenied(
        "Only the author or a moderator can delete",
      );
    }
    message.deletedAt = iso(this.nowMs());
    message.text = "";
    message.attachments = [];
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_deleted",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      messageId: message.id,
      message: clone(message),
    });
    this.persist();
    return {};
  },

  async getHistory(req: GetHistoryRequest): Promise<GetHistoryResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const room = this.roomForMember(req.roomId, userId);
    let list = [...(this.state.messages[room.id] ?? [])].sort(
      (a, b) => a.roomSeq - b.roomSeq,
    );
    if (req.afterSeq !== undefined)
      list = list.filter((m) => m.roomSeq > req.afterSeq!);
    if (req.beforeSeq !== undefined)
      list = list.filter((m) => m.roomSeq < req.beforeSeq!);
    const limit = Math.min(200, Math.max(1, req.limit ?? 50));
    let page: Message[];
    let hasMore: boolean;
    if (req.beforeSeq !== undefined && req.afterSeq === undefined) {
      hasMore = list.length > limit;
      page = list.slice(Math.max(0, list.length - limit));
    } else {
      hasMore = list.length > limit;
      page = list.slice(0, limit);
    }
    return {
      messages: clone(page),
      hasMore,
      firstSeq: page[0]?.roomSeq ?? 0,
      lastSeq: page[page.length - 1]?.roomSeq ?? 0,
    };
  },

  async searchMessages(
    req: SearchMessagesRequest,
  ): Promise<SearchMessagesResponse> {
    const startedAt = this.nowFn();
    await this.arrive();
    const userId = this.requireUserId();
    const query = typeof req?.query === "string" ? req.query.trim() : "";
    if (!query)
      throw apiErrors.invalidArgument("Search query is required", "query");
    if ([...query].length > 256) {
      throw apiErrors.invalidArgument(
        "Search query must be at most 256 characters",
        "query",
      );
    }
    if (
      query.includes("\u0000") ||
      query.includes("\r") ||
      query.includes("\n")
    ) {
      throw apiErrors.invalidArgument(
        "Search query contains invalid characters",
        "query",
      );
    }
    const rawLimit = req?.limit ?? 0;
    if (!Number.isInteger(rawLimit) || rawLimit < 0 || rawLimit > 50) {
      throw apiErrors.invalidArgument("limit must be 1..50", "limit");
    }
    const limit = rawLimit === 0 ? 25 : rawLimit;
    const offset = decodeSearchCursor(req?.cursor);
    if (offset === null)
      throw apiErrors.invalidArgument("Invalid search cursor", "cursor");
    const tokens = tokenizeQuery(query);
    if (tokens.length === 0) {
      return { hits: [], tookMs: Math.max(0, this.nowFn() - startedAt) };
    }

    const joinedRoomIds = new Set(
      this.state.members
        .filter((member) => member.userId === userId)
        .map((member) => member.roomId),
    );
    const workspaceId = (req?.workspaceId ?? "").trim();
    const workspaceRoomIds = workspaceId
      ? new Set(
          this.state.channels
            .filter((channel) => channel.workspaceId === workspaceId)
            .map((channel) => channel.id),
        )
      : null;

    const matches: Array<{
      message: Message;
      roomName: string;
      score: number;
    }> = [];
    for (const room of this.state.rooms) {
      if (!joinedRoomIds.has(room.id)) continue;
      if (workspaceRoomIds && !workspaceRoomIds.has(room.id)) continue;
      for (const message of this.state.messages[room.id] ?? []) {
        if (message.deletedAt) continue;
        const score = searchScoreText(message.text, tokens);
        if (score <= 0) continue;
        matches.push({ message, roomName: room.name, score });
      }
    }
    matches.sort(
      (a, b) =>
        b.score - a.score ||
        a.message.id.localeCompare(b.message.id) ||
        a.message.roomId.localeCompare(b.message.roomId),
    );
    const page = matches.slice(offset, offset + limit);
    const hasMore = matches.length > offset + page.length;
    const hits = page.map(({ message, roomName, score }) => ({
      message: clone(message),
      score,
      roomName,
      snippet: makeSnippet(plainTextFromMarkdown(message.text), tokens, 220),
    }));
    return {
      hits,
      ...(hasMore
        ? { nextCursor: encodeSearchCursor(offset + page.length) }
        : {}),
      tookMs: Math.max(0, this.nowFn() - startedAt),
    };
  },

  async toggleMessageReaction(
    req: ToggleMessageReactionRequest,
  ): Promise<ToggleMessageReactionResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const emoji = typeof req?.emoji === "string" ? req.emoji.trim() : "";
    if (!emoji)
      throw apiErrors.invalidArgument("Invalid reaction emoji", "emoji");
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) throw apiErrors.notFound("Message not found");
    const reactions = (message.reactions ?? []).map((reaction) => ({
      ...reaction,
    }));
    const existing = reactions.find((reaction) => reaction.emoji === emoji);
    if (existing?.mine) {
      existing.count -= 1;
      existing.mine = false;
      if (existing.count <= 0) {
        const idx = reactions.indexOf(existing);
        if (idx >= 0) reactions.splice(idx, 1);
      }
    } else if (existing) {
      existing.count += 1;
      existing.mine = true;
    } else {
      reactions.push({ emoji, count: 1, mine: true });
    }
    message.reactions = reactions;
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return { message: clone(message) };
  },

  async pinMessage(req: PinMessageRequest): Promise<PinMessageResponse> {
    await this.arrive();
    const userId = this.requireUserId();
    const { message, room } = this.findMessage(req.messageId);
    this.roomForMember(room.id, userId);
    if (message.deletedAt) throw apiErrors.notFound("Message not found");
    if (!!message.pinned === !!req.pinned) return { message: clone(message) };
    message.pinned = !!req.pinned;
    const seq = this.nextRoomSeq(room);
    this.publishRoom(room.id, {
      type: "message_updated",
      roomSeq: seq,
      createdAtMs: this.nowMs(),
      message: clone(message),
    });
    this.persist();
    return { message: clone(message) };
  },
} satisfies ThisType<MockBackendInternal>;
