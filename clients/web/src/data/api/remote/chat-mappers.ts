import type { Timestamp } from "@bufbuild/protobuf/wkt";
import type {
  Attachment as ProtoAttachment,
  AuthResult as ProtoAuthResult,
  Document as ProtoDocument,
  ForumComment as ProtoForumComment,
  ForumPost as ProtoForumPost,
  Message as ProtoMessage,
  MessageSearchHit as ProtoMessageSearchHit,
  Room as ProtoRoom,
  SearchMessagesResponse as ProtoSearchMessagesResponse,
  User as ProtoUser,
  UserPreferences as ProtoPrefs,
} from "../../../gen/chat/v1/chat_pb";
import type {
  Attachment,
  AuthResult,
  Document,
  ForumComment,
  ForumPost,
  Message,
  MessageSearchHit,
  ReadState,
  Room,
  SearchMessagesResponse,
  User,
} from "../../../core/api/types";
import {
  attachmentStatus,
  authMethod,
  iso,
  isoOr,
  messageKind,
  mfaMethod,
  parseBigInt,
  roomKind,
  voteValue,
} from "./proto";

/* ---------------------------- DTO mapping ----------------------------- */

export function mapUser(user: ProtoUser): User {
  return {
    id: user.id,
    handle: user.handle,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl || undefined,
    createdAt: iso(user.createdAt),
    team: user.team || undefined,
    email: user.email || undefined,
    emailVerified: user.email ? user.emailVerified : undefined,
    mfaEnabled: user.mfaEnabled,
  };
}

export function mapRoom(room: ProtoRoom): Room {
  return {
    id: room.id,
    kind: roomKind(room.kind),
    name: room.name,
    topic: room.topic,
    ownerId: room.ownerId,
    lastSeq: parseBigInt(room.lastSeq),
    lastActivityAtMs: parseBigInt(room.lastActivityAtMs),
    createdAt: isoOr(room.createdAt),
  };
}

export function mapReadState(rs: {
  roomId: string;
  userId: string;
  lastReadSeq: bigint;
  updatedAt?: Timestamp;
}): ReadState {
  return {
    roomId: rs.roomId,
    userId: rs.userId,
    lastReadSeq: parseBigInt(rs.lastReadSeq),
    updatedAt: isoOr(rs.updatedAt),
  };
}

export function mapAttachment(att: ProtoAttachment): Attachment {
  const isImage = att.contentType.startsWith("image/");
  return {
    id: att.id,
    filename: att.filename,
    contentType: att.contentType,
    size: parseBigInt(att.size),
    status: attachmentStatus(att.status),
    downloadUrl: att.downloadUrl,
    width: att.width || undefined,
    height: att.height || undefined,
    createdAt: isoOr(att.createdAt),
    kind: isImage ? "image" : "file",
  };
}

export function mapMessage(msg: ProtoMessage): Message {
  return {
    id: msg.id,
    roomId: msg.roomId,
    roomSeq: parseBigInt(msg.roomSeq),
    senderId: msg.senderId,
    clientMessageId: msg.clientMessageId,
    kind: messageKind(msg.kind),
    text: msg.text,
    attachments: msg.attachments.map(mapAttachment),
    replyToMessageId: msg.replyToMessageId || undefined,
    createdAt: isoOr(msg.createdAt),
    editedAt: iso(msg.editedAt),
    deletedAt: iso(msg.deletedAt),
    reactions: msg.reactions.map((reaction) => ({
      emoji: reaction.emoji,
      count: reaction.count,
      mine: reaction.mine,
    })),
    pinned: msg.pinned,
  };
}

export function mapSearchHit(
  hit: ProtoMessageSearchHit,
): MessageSearchHit | null {
  if (!hit.message) return null;
  return {
    message: mapMessage(hit.message),
    score: hit.score,
    roomName: hit.roomName,
    snippet: hit.snippet,
  };
}

export function mapSearchMessagesResponse(
  res: ProtoSearchMessagesResponse,
): SearchMessagesResponse {
  const hits: MessageSearchHit[] = [];
  for (const hit of res.hits) {
    const mapped = mapSearchHit(hit);
    if (mapped) hits.push(mapped);
  }
  return {
    hits,
    nextCursor: res.nextCursor || undefined,
    tookMs: res.tookMs,
  };
}

export function mapForumPost(post: ProtoForumPost): ForumPost {
  return {
    id: post.id,
    roomId: post.roomId,
    roomSeq: parseBigInt(post.roomSeq),
    authorId: post.authorId,
    clientPostId: post.clientPostId,
    title: post.title,
    body: post.body,
    score: parseBigInt(post.score),
    upvotes: post.upvotes,
    downvotes: post.downvotes,
    myVote: voteValue(post.myVote),
    commentCount: post.commentCount,
    pinned: post.pinned,
    tags: post.tags,
    createdAt: isoOr(post.createdAt),
    editedAt: iso(post.editedAt),
    deletedAt: iso(post.deletedAt),
  };
}

export function mapForumComment(comment: ProtoForumComment): ForumComment {
  return {
    id: comment.id,
    roomId: comment.roomId,
    postId: comment.postId,
    roomSeq: parseBigInt(comment.roomSeq),
    authorId: comment.authorId,
    clientCommentId: comment.clientCommentId,
    parentCommentId: comment.parentCommentId,
    depth: comment.depth,
    body: comment.body,
    score: parseBigInt(comment.score),
    upvotes: comment.upvotes,
    downvotes: comment.downvotes,
    myVote: voteValue(comment.myVote),
    replyCount: comment.replyCount,
    createdAt: isoOr(comment.createdAt),
    editedAt: iso(comment.editedAt),
    deletedAt: iso(comment.deletedAt),
  };
}

export function mapDocument(doc: ProtoDocument): Document {
  return {
    roomId: doc.roomId,
    title: doc.title,
    bodyMarkdown: doc.bodyMarkdown,
    revision: parseBigInt(doc.revision),
    updatedBy: doc.updatedBy,
    updatedAt: isoOr(doc.updatedAt),
    createdAt: isoOr(doc.createdAt),
  };
}

export function mapPreferences(prefs: ProtoPrefs) {
  return {
    appearance: prefs.appearance as unknown as Record<string, unknown> as never,
    version: parseBigInt(prefs.version),
    updatedAt: isoOr(prefs.updatedAt),
  };
}

export function mapAuthResult(result: ProtoAuthResult): AuthResult {
  if (result.outcome.case === "session") {
    const grant = result.outcome.value;
    return {
      session: {
        token: grant.token,
        sessionId: grant.sessionId,
        expiresAt: isoOr(grant.expiresAt),
        user: mapUser(grant.user!),
        authMethod: authMethod(grant.authMethod),
        mfaVerified: grant.mfaVerified,
        emailVerified: grant.emailVerified,
        stepUpExpiresAt: iso(grant.stepUpExpiresAt),
      },
    };
  }
  if (result.outcome.case === "mfa") {
    const challenge = result.outcome.value;
    return {
      mfa: {
        challengeToken: challenge.challengeToken,
        expiresAt: isoOr(challenge.expiresAt),
        methods: challenge.methods.map(mfaMethod),
      },
    };
  }
  return {};
}
