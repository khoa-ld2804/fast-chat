import type {
  Attachment,
  Document,
  ForumComment,
  ForumPost,
  MfaMethod,
  Message,
  PasskeyInfo,
  ReadState,
  Room,
  RoomMember,
  SessionInfo,
  User,
  UserPreferences,
  Workspace,
  WorkspaceChannel,
} from "../../../core/api/types.ts";
import type { WorkspaceState } from "../../../core/permissions/types.ts";
import type { MockProjectsState } from "../../projects/mock-backend.ts";

export interface ApiStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MockBackendOptions {
  /** Deterministic artificial latency in ms (default 12; use 0 in tests). */
  latencyMs?: number;
  /** Injectable clock (epoch ms). */
  now?: () => number;
  /** Injectable storage; pass null to disable persistence. */
  storage?: ApiStorage | null;
  storageKey?: string;
  /** Debug helper to retrieve verification/reset tokens in tests. */
  exposeTokens?: boolean;
}

export const DEMO_EMAIL = "alex@example.com";
export const DEMO_PASSWORD = "demo-password";
export const DEMO_MFA_EMAIL = "mfa@example.com";
export const DEMO_MFA_PASSWORD = "mfa-password";
export const DEMO_TOTP_CODE = "123456";
export const DEMO_RECOVERY_CODES = [
  "recovery-0001",
  "recovery-0002",
  "recovery-0003",
  "recovery-0004",
  "recovery-0005",
  "recovery-0006",
  "recovery-0007",
  "recovery-0008",
  "recovery-0009",
  "recovery-0010",
];

export const FORUM_ROOM_ID = "design-review";
export const DOCUMENT_ROOM_ID = "design-notes";
export const DEFAULT_STORAGE_KEY = "chat.mock.api.v1";
export const DEFAULT_PREFERENCES_VERSION = 1;

export interface StoredSession {
  token: string;
  info: SessionInfo;
  userId: string;
}

export interface StoredUpload {
  attachment: Attachment;
  userId: string;
  roomId?: string;
}

export interface StoredCeremony {
  kind: "passkey-register" | "passkey-assert" | "totp-enroll";
  userId?: string;
  purpose?: "login" | "step_up";
  name?: string;
  expiresAtMs: number;
  secret?: string;
}

export interface MockState {
  schema: 1;
  seq: number;
  users: Record<string, User>;
  credentials: Record<string, { userId: string; password: string }>;
  emailIndex: Record<string, string>;
  sessions: Record<string, StoredSession>;
  activeToken: string | null;
  rooms: Room[];
  activeWorkspaceId: string;
  workspaces: Workspace[];
  channels: WorkspaceChannel[];
  workspaceAccess: Record<string, WorkspaceState>;
  members: RoomMember[];
  messages: Record<string, Message[]>;
  readStates: Record<string, ReadState>;
  forumPosts: Record<string, ForumPost>;
  forumComments: Record<string, ForumComment>;
  documents: Record<string, Document>;
  preferences: Record<string, UserPreferences>;
  preferenceRequests: Record<string, UserPreferences>;
  passkeys: Record<string, PasskeyInfo[]>;
  identities: Record<
    string,
    {
      provider: string;
      email?: string;
      emailVerified: boolean;
      createdAt: string;
    }[]
  >;
  recoveryCodes: Record<string, string[]>;
  mfaChallenges: Record<
    string,
    { userId: string; expiresAtMs: number; methods: MfaMethod[] }
  >;
  ceremonies: Record<string, StoredCeremony>;
  verifications: Record<
    string,
    { userId: string; email: string; expiresAtMs: number }
  >;
  passwordResets: Record<string, { userId: string; expiresAtMs: number }>;
  uploads: Record<string, StoredUpload>;
  roomRequests: Record<string, string>;
  projects: MockProjectsState;
}
