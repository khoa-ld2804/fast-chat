import { base32Encode } from "../../../core/auth/base32.ts";
import {
  MAX_MFA_ATTEMPTS,
  STEP_UP_WINDOW_MS,
  TOTP_ENROLLMENT_TTL_MS,
} from "../../../core/auth/constants.ts";
import {
  base64UrlEncode,
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
} from "../../../core/auth/hash.ts";
import { buildOtpauthUri, verifyTotp } from "../../../core/auth/totp.ts";
import type {
  AuthResult,
  MfaMethod,
  MfaStatus,
  SessionOutcome,
  StepUpProof,
  TotpEnrollment,
} from "../../../core/auth/types.ts";
import { fail, hashPassword, ok } from "./helpers.ts";
import type { BackendContext } from "./runtime.ts";
import type { StoredCeremony } from "./types.ts";

export interface MfaMethods {
  completeMfa(
    challengeToken: string,
    method: MfaMethod,
    code: string,
    device: { deviceId?: string; deviceName?: string },
  ): AuthResult<SessionOutcome>;
  getMfaStatus(): AuthResult<MfaStatus>;
  beginTotpEnrollment(): AuthResult<TotpEnrollment>;
  confirmTotpEnrollment(
    ceremonyId: string,
    code: string,
  ): AuthResult<{ recoveryCodes: string[] }>;
  disableTotp(method: MfaMethod, code: string): AuthResult<null>;
  regenerateRecoveryCodes(
    method: MfaMethod,
    code: string,
  ): AuthResult<{ recoveryCodes: string[] }>;
  stepUp(proof: StepUpProof): AuthResult<{ stepUpExpiresAt: number }>;
}

export function createMfaMethods(ctx: BackendContext): MfaMethods {
  const {
    now,
    random,
    load,
    save,
    findUser,
    queueSecurityNotice,
    toGrant,
    revokeOtherSessions,
    issueSession,
    requireAuthAt,
    requireStepUp,
    verifySecondFactor,
    generateRecoveryCodes,
    mfaStatusFor,
  } = ctx;

  return {
    completeMfa(challengeToken, method, code, device) {
      const at = now();
      const state = load();
      const hash = sha256Hex(challengeToken);
      const index = state.challenges.findIndex((entry) =>
        timingSafeEqualHex(entry.tokenHash, hash),
      );
      if (index < 0) {
        save(state);
        return fail("mfa_challenge_expired");
      }
      const challenge = state.challenges[index];
      if (challenge.expiresAt <= at || challenge.attempts >= MAX_MFA_ATTEMPTS) {
        state.challenges.splice(index, 1);
        save(state);
        return fail("mfa_challenge_expired");
      }
      const user = findUser(state, challenge.userId);
      if (!user) {
        state.challenges.splice(index, 1);
        save(state);
        return fail("mfa_challenge_expired");
      }
      if (method === "recovery_code" && !challenge.methods.includes(method)) {
        // Still count as a failed attempt; never reveal which methods exist.
        challenge.attempts += 1;
        save(state);
        return fail("invalid_code", {
          attemptsRemaining: Math.max(0, MAX_MFA_ATTEMPTS - challenge.attempts),
        });
      }
      const proof = verifySecondFactor(state, user, method, code, at);
      if (!proof.ok) {
        challenge.attempts += 1;
        const remaining = Math.max(0, MAX_MFA_ATTEMPTS - challenge.attempts);
        if (remaining === 0) state.challenges.splice(index, 1);
        save(state);
        return remaining === 0
          ? fail("mfa_challenge_expired", { attemptsRemaining: 0 })
          : fail("invalid_code", { attemptsRemaining: remaining });
      }
      state.challenges.splice(index, 1);
      const issued = issueSession(
        state,
        user,
        challenge.authMethod,
        true,
        device,
        at,
      );
      const grant = toGrant(state, issued.session, issued.rawToken, user);
      save(state);
      return ok({ kind: "session", grant });
    },

    getMfaStatus() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      save(state);
      return ok(mfaStatusFor(state, auth.value.session, auth.value.user.id));
    },

    beginTotpEnrollment() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user, session } = auth.value;
      if (state.totp[user.id]) {
        save(state);
        return fail("invalid_request");
      }
      const secretBase32 = base32Encode(random(20));
      const ceremony: StoredCeremony = {
        id: randomToken("ctc_", 12),
        kind: "totp_enroll",
        challenge: base64UrlEncode(random(16)),
        userId: user.id,
        sessionId: session.id,
        secretBase32,
        attempts: 0,
        expiresAt: at + TOTP_ENROLLMENT_TTL_MS,
      };
      state.ceremonies.push(ceremony);
      save(state);
      return ok({
        ceremonyId: ceremony.id,
        otpauthUri: buildOtpauthUri(user.email, secretBase32),
        secretBase32,
        expiresAt: ceremony.expiresAt,
      });
    },

    confirmTotpEnrollment(ceremonyId, code) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const index = state.ceremonies.findIndex(
        (entry) => entry.id === ceremonyId && entry.kind === "totp_enroll",
      );
      if (index < 0) {
        save(state);
        return fail("invalid_ceremony");
      }
      const ceremony = state.ceremonies[index];
      if (ceremony.expiresAt <= at || ceremony.attempts >= MAX_MFA_ATTEMPTS) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("ceremony_expired");
      }
      if (
        ceremony.userId !== auth.value.user.id ||
        ceremony.sessionId !== auth.value.session.id
      ) {
        save(state);
        return fail("invalid_ceremony");
      }
      if (state.totp[auth.value.user.id]) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("invalid_request");
      }
      const verification = verifyTotp(
        ceremony.secretBase32 ?? "",
        code,
        at,
        null,
      );
      if (!verification.ok || verification.step === null) {
        ceremony.attempts += 1;
        const remaining = MAX_MFA_ATTEMPTS - ceremony.attempts;
        if (remaining <= 0) {
          state.ceremonies.splice(index, 1);
          save(state);
          return fail("ceremony_expired", { attemptsRemaining: 0 });
        }
        save(state);
        return fail("invalid_code", { attemptsRemaining: remaining });
      }
      state.ceremonies.splice(index, 1);
      const { user, session } = auth.value;
      state.totp[user.id] = {
        secretBase32: ceremony.secretBase32 ?? "",
        enabledAt: at,
        lastUsedStep: verification.step,
      };
      const recoveryCodes = generateRecoveryCodes(state, user.id);
      revokeOtherSessions(state, user.id, session.id, at);
      queueSecurityNotice(
        state,
        user,
        "Authenticator codes were turned on",
        at,
      );
      save(state);
      return ok({ recoveryCodes });
    },

    disableTotp(method, code) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user, session } = auth.value;
      if (!state.totp[user.id]) {
        save(state);
        return fail("invalid_request");
      }
      const proof = verifySecondFactor(state, user, method, code, at);
      if (!proof.ok) {
        save(state);
        return proof;
      }
      delete state.totp[user.id];
      delete state.recoveryCodes[user.id];
      revokeOtherSessions(state, user.id, session.id, at);
      queueSecurityNotice(
        state,
        user,
        "Authenticator codes were turned off",
        at,
      );
      save(state);
      return ok(null);
    },

    regenerateRecoveryCodes(method, code) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const stepped = requireStepUp(auth.value);
      if (!stepped.ok) {
        save(state);
        return stepped;
      }
      const { user } = auth.value;
      if (!state.totp[user.id]) {
        save(state);
        return fail("invalid_request");
      }
      const proof = verifySecondFactor(state, user, method, code, at);
      if (!proof.ok) {
        save(state);
        return proof;
      }
      const recoveryCodes = generateRecoveryCodes(state, user.id);
      queueSecurityNotice(state, user, "Recovery codes were regenerated", at);
      save(state);
      return ok({ recoveryCodes });
    },

    stepUp(proof) {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      const { user, session } = auth.value;
      let verified = false;
      if (proof.method === "password") {
        if (user.passwordHash !== null && user.passwordSalt !== null) {
          verified = timingSafeEqualHex(
            user.passwordHash,
            hashPassword(proof.code ?? "", user.passwordSalt),
          );
        }
        if (!verified) {
          save(state);
          return fail("invalid_credentials");
        }
      } else if (proof.method === "totp" || proof.method === "recovery_code") {
        const result = verifySecondFactor(
          state,
          user,
          proof.method,
          proof.code ?? "",
          at,
        );
        if (!result.ok) {
          save(state);
          return result;
        }
      } else {
        save(state);
        return fail("invalid_request");
      }
      session.stepUpAt = at;
      save(state);
      return ok({ stepUpExpiresAt: at + STEP_UP_WINDOW_MS });
    },
  };
}
