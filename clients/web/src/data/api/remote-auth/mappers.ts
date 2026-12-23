/* Wire-to-domain mappers for users, grants, sessions, and passkeys. */
import type {
  AuthUser,
  PasskeyInfo,
  SessionGrant,
  SessionInfo,
} from "../../../core/auth/types.ts";
import type {
  AuthResult as ApiAuthResult,
  User as ApiUser,
} from "../../../core/api/types.ts";

export function parseIsoMs(value: string | undefined): number {
  if (!value) return 0;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : 0;
}

export function toAuthUser(user: ApiUser): AuthUser {
  return {
    id: user.id,
    email: user.email ?? "",
    handle: user.handle,
    displayName: user.displayName,
    emailVerified: !!user.emailVerified,
    createdAt: parseIsoMs(user.createdAt),
  };
}

export function toGrant(
  session: NonNullable<ApiAuthResult["session"]>,
): SessionGrant {
  return {
    token: session.token,
    sessionId: session.sessionId,
    expiresAt: parseIsoMs(session.expiresAt),
    user: toAuthUser(session.user),
    authMethod: session.authMethod,
    mfaVerified: session.mfaVerified,
    emailVerified: session.emailVerified,
    stepUpExpiresAt: parseIsoMs(session.stepUpExpiresAt),
  };
}

export function toSessionInfo(s: {
  id: string;
  deviceId: string;
  deviceName?: string;
  userAgent?: string;
  authMethod: "password" | "passkey" | "oidc";
  mfaVerified: boolean;
  createdAt?: string;
  lastUsedAt?: string;
  expiresAt?: string;
  current: boolean;
}): SessionInfo {
  return {
    id: s.id,
    deviceId: s.deviceId,
    deviceName: s.deviceName ?? "Web",
    userAgent: s.userAgent ?? "",
    authMethod: s.authMethod,
    mfaVerified: s.mfaVerified,
    createdAt: parseIsoMs(s.createdAt),
    lastUsedAt: parseIsoMs(s.lastUsedAt),
    expiresAt: parseIsoMs(s.expiresAt),
    current: s.current,
  };
}

export function toPasskeyInfo(p: {
  id: string;
  name: string;
  transports: string[];
  backupEligible: boolean;
  backupState: boolean;
  createdAt: string;
  lastUsedAt?: string;
}): PasskeyInfo {
  return {
    id: p.id,
    name: p.name,
    transports: p.transports,
    backupEligible: p.backupEligible,
    backupState: p.backupState,
    createdAt: parseIsoMs(p.createdAt),
    lastUsedAt: p.lastUsedAt ? parseIsoMs(p.lastUsedAt) : null,
  };
}
