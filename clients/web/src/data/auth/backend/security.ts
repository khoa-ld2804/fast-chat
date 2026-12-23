import {
  formatRecoveryCode,
  canonicalRecoveryCode,
} from "../../../core/auth/base32.ts";
import {
  MFA_CHALLENGE_TTL_MS,
  RECOVERY_CODE_COUNT,
  STEP_UP_WINDOW_MS,
} from "../../../core/auth/constants.ts";
import {
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
} from "../../../core/auth/hash.ts";
import { verifyTotp } from "../../../core/auth/totp.ts";
import type {
  AuthMethod,
  AuthResult,
  MfaChallenge,
  MfaMethod,
  MfaStatus,
  PasskeyInfo,
  SecurityOverview,
  SessionInfo,
} from "../../../core/auth/types.ts";
import { fail, ok, publicUser } from "./helpers.ts";
import {
  MOCK_OIDC_PROVIDERS,
  type MockAuthState,
  type StoredPasskey,
  type StoredRecoveryCode,
  type StoredSession,
  type StoredUser,
} from "./types.ts";

interface SecurityCore {
  random: (length: number) => Uint8Array;
  sessionInfo: (state: MockAuthState, session: StoredSession) => SessionInfo;
}

export interface SecurityHelpers {
  issueChallenge(
    state: MockAuthState,
    user: StoredUser,
    authMethod: AuthMethod,
    at: number,
  ): MfaChallenge;
  userHasRecoveryCodes(state: MockAuthState, userId: string): boolean;
  verifySecondFactor(
    state: MockAuthState,
    user: StoredUser,
    method: MfaMethod,
    code: string,
    at: number,
  ): AuthResult<null>;
  generateRecoveryCodes(state: MockAuthState, userId: string): string[];
  mfaStatusFor(
    state: MockAuthState,
    session: StoredSession,
    userId: string,
  ): MfaStatus;
  publicPasskey(passkey: StoredPasskey): PasskeyInfo;
  buildOverview(
    state: MockAuthState,
    user: StoredUser,
    session: StoredSession,
    at: number,
  ): SecurityOverview;
}

export function createSecurityHelpers(core: SecurityCore): SecurityHelpers {
  const { random, sessionInfo } = core;

  function issueChallenge(
    state: MockAuthState,
    user: StoredUser,
    authMethod: AuthMethod,
    at: number,
  ): MfaChallenge {
    const token = randomToken("ctm_", 24);
    const challenge: MfaChallenge = {
      challengeToken: token,
      expiresAt: at + MFA_CHALLENGE_TTL_MS,
      methods: userHasRecoveryCodes(state, user.id)
        ? ["totp", "recovery_code"]
        : ["totp"],
      email: user.email,
    };
    state.challenges = state.challenges.filter((entry) => entry.expiresAt > at);
    state.challenges.push({
      tokenHash: sha256Hex(token),
      userId: user.id,
      email: user.email,
      authMethod,
      methods: challenge.methods,
      expiresAt: challenge.expiresAt,
      attempts: 0,
    });
    return challenge;
  }

  function userHasRecoveryCodes(state: MockAuthState, userId: string): boolean {
    const codes = state.recoveryCodes[userId] ?? [];
    return codes.some((code) => code.usedAt === null);
  }

  function verifySecondFactor(
    state: MockAuthState,
    user: StoredUser,
    method: MfaMethod,
    code: string,
    at: number,
  ): AuthResult<null> {
    if (method === "totp") {
      const totp = state.totp[user.id];
      if (!totp) return fail("invalid_code");
      const verification = verifyTotp(
        totp.secretBase32,
        code,
        at,
        totp.lastUsedStep,
      );
      if (!verification.ok || verification.step === null)
        return fail("invalid_code");
      totp.lastUsedStep = verification.step;
      return ok(null);
    }
    if (method === "recovery_code") {
      const canonical = canonicalRecoveryCode(code);
      if (!canonical) return fail("invalid_code");
      const hash = sha256Hex(canonical);
      const codes = state.recoveryCodes[user.id] ?? [];
      const match = codes.find(
        (entry) =>
          entry.usedAt === null && timingSafeEqualHex(entry.codeHash, hash),
      );
      if (!match) return fail("invalid_code");
      match.usedAt = at;
      return ok(null);
    }
    return fail("invalid_code");
  }

  function generateRecoveryCodes(
    state: MockAuthState,
    userId: string,
  ): string[] {
    const codes: string[] = [];
    const stored: StoredRecoveryCode[] = [];
    for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
      const formatted = formatRecoveryCode(random(16));
      const canonical = canonicalRecoveryCode(formatted);
      if (!canonical) continue;
      codes.push(canonical);
      stored.push({ codeHash: sha256Hex(canonical), usedAt: null });
    }
    state.recoveryCodes[userId] = stored;
    return codes;
  }

  function mfaStatusFor(
    state: MockAuthState,
    session: StoredSession,
    userId: string,
  ): MfaStatus {
    return {
      totpEnabled: Boolean(state.totp[userId]),
      recoveryCodesRemaining: (state.recoveryCodes[userId] ?? []).filter(
        (entry) => entry.usedAt === null,
      ).length,
      stepUpExpiresAt: session.stepUpAt + STEP_UP_WINDOW_MS,
    };
  }

  function publicPasskey(passkey: StoredPasskey): PasskeyInfo {
    return {
      id: passkey.id,
      name: passkey.name,
      transports: [...passkey.transports],
      backupEligible: passkey.backupEligible,
      backupState: passkey.backupState,
      createdAt: passkey.createdAt,
      lastUsedAt: passkey.lastUsedAt,
    };
  }

  function buildOverview(
    state: MockAuthState,
    user: StoredUser,
    session: StoredSession,
    at: number,
  ): SecurityOverview {
    return {
      user: publicUser(user),
      hasPassword: user.passwordHash !== null,
      mfa: mfaStatusFor(state, session, user.id),
      passkeys: state.passkeys
        .filter((entry) => entry.userId === user.id)
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(publicPasskey),
      sessions: state.sessions
        .filter(
          (entry) =>
            entry.userId === user.id &&
            entry.revokedAt === null &&
            entry.expiresAt > at,
        )
        .map((entry) => sessionInfo(state, entry))
        .sort(
          (a, b) =>
            Number(b.current) - Number(a.current) ||
            b.lastUsedAt - a.lastUsedAt,
        ),
      identities: state.identities
        .filter((entry) => entry.userId === user.id)
        .map((identity) => ({
          provider: identity.provider,
          displayName: identity.displayName,
          email: identity.email,
          emailVerified: identity.emailVerified,
          createdAt: identity.createdAt,
        })),
      providers: [...MOCK_OIDC_PROVIDERS],
      stepUpExpiresAt: session.stepUpAt + STEP_UP_WINDOW_MS,
    };
  }

  return {
    issueChallenge,
    userHasRecoveryCodes,
    verifySecondFactor,
    generateRecoveryCodes,
    mfaStatusFor,
    publicPasskey,
    buildOverview,
  };
}
