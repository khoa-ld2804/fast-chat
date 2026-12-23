import { timestampDate, type Timestamp } from "@bufbuild/protobuf/wkt";
import {
  AttachmentStatus,
  AuthMethod,
  ForumTargetType,
  ForumVoteValue,
  MessageKind,
  MfaMethod,
  RoomKind,
} from "../../../gen/chat/v1/chat_pb";
import type {
  Attachment,
  AuthResult,
  ForumPost,
  Message,
  RoomKind as ApiRoomKind,
} from "../../../core/api/types";

/* ---------------------------- enum + time ----------------------------- */

export function parseBigInt(
  value: bigint | string | number | undefined | null,
): number {
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number(value);
  return typeof value === "number" ? value : 0;
}

export function iso(ts: Timestamp | undefined): string | undefined {
  return ts ? timestampDate(ts).toISOString() : undefined;
}

export function isoOr(ts: Timestamp | undefined): string {
  return iso(ts) ?? new Date(0).toISOString();
}

export function roomKind(kind: RoomKind): ApiRoomKind {
  switch (kind) {
    case RoomKind.GROUP:
      return "group";
    case RoomKind.DIRECT:
      return "direct";
    case RoomKind.FORUM:
      return "forum";
    case RoomKind.DOCUMENT:
      return "document";
    default:
      return "unspecified";
  }
}

export function roomKindToProto(kind: ApiRoomKind | undefined): RoomKind {
  switch (kind) {
    case "group":
      return RoomKind.GROUP;
    case "direct":
      return RoomKind.DIRECT;
    case "forum":
      return RoomKind.FORUM;
    case "document":
      return RoomKind.DOCUMENT;
    default:
      return RoomKind.UNSPECIFIED;
  }
}

export function messageKind(kind: MessageKind): Message["kind"] {
  switch (kind) {
    case MessageKind.TEXT:
      return "text";
    case MessageKind.IMAGE:
      return "image";
    case MessageKind.FILE:
      return "file";
    case MessageKind.AUDIO:
      return "audio";
    case MessageKind.SYSTEM:
      return "system";
    default:
      return "text";
  }
}

export function messageKindToProto(kind: Message["kind"]): MessageKind {
  switch (kind) {
    case "image":
      return MessageKind.IMAGE;
    case "file":
      return MessageKind.FILE;
    case "audio":
      return MessageKind.AUDIO;
    case "system":
      return MessageKind.SYSTEM;
    case "text":
    default:
      return MessageKind.TEXT;
  }
}

export function attachmentStatus(
  status: AttachmentStatus,
): Attachment["status"] {
  switch (status) {
    case AttachmentStatus.PENDING:
      return "pending";
    case AttachmentStatus.READY:
      return "ready";
    case AttachmentStatus.DELETED:
      return "deleted";
    default:
      return "pending";
  }
}

export function authMethod(
  method: AuthMethod,
): AuthResult extends never ? never : "password" | "passkey" | "oidc" {
  switch (method) {
    case AuthMethod.PASSKEY:
      return "passkey";
    case AuthMethod.OIDC:
      return "oidc";
    default:
      return "password";
  }
}

export function mfaMethod(method: MfaMethod): "totp" | "recovery_code" {
  return method === MfaMethod.RECOVERY_CODE ? "recovery_code" : "totp";
}

export function voteValue(value: ForumVoteValue): ForumPost["myVote"] {
  switch (value) {
    case ForumVoteValue.UP:
      return "up";
    case ForumVoteValue.DOWN:
      return "down";
    default:
      return "none";
  }
}

export function voteValueToProto(
  value: ForumPost["myVote"] | undefined,
): ForumVoteValue {
  switch (value) {
    case "up":
      return ForumVoteValue.UP;
    case "down":
      return ForumVoteValue.DOWN;
    default:
      return ForumVoteValue.NONE;
  }
}

export function targetType(
  value: "post" | "comment" | undefined,
): ForumTargetType {
  return value === "comment" ? ForumTargetType.COMMENT : ForumTargetType.POST;
}
