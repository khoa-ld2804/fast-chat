import {
  MAX_PASSKEYS,
  PASSKEY_NAME_MAX,
  STEP_UP_WINDOW_MS,
} from "../../../core/auth/constants.ts";
import { remainingAuthMethodCount } from "../../../core/auth/flows.ts";
import {
  base64UrlEncode,
  randomToken,
  sha256Hex,
} from "../../../core/auth/hash.ts";
import type {
  AuthResult,
  PasskeyAssertionOutcome,
  PasskeyInfo,
} from "../../../core/auth/types.ts";
import { validatePasskeyName } from "../../../core/auth/validation.ts";
import {
  clone,
  fail,
  newId,
  ok,
  sanitizeDeviceName,
  validDeviceId,
} from "./helpers.ts";
import type { BackendContext } from "./runtime.ts";
import type { StoredCeremony, StoredPasskey } from "./types.ts";

export interface PasskeyMethods {
  beginPasskeyAssertion(
    purpose: "login" | "step_up",
    device?: { deviceId?: string; deviceName?: string },
  ): AuthResult<{ ceremonyId: string; challenge: string; expiresAt: number }>;
  finishPasskeyAssertion(
    ceremonyId: string,
  ): AuthResult<PasskeyAssertionOutcome>;
  listPasskeys(): AuthResult<PasskeyInfo[]>;
  beginPasskeyRegistration(): AuthResult<{
    ceremonyId: string;
    challenge: string;
    expiresAt: number;
  }>;
  finishPasskeyRegistration(
    ceremonyId: string,
    name?: string,
  ): AuthResult<PasskeyInfo>;
  deletePasskey(passkeyId: string): AuthResult<null>;
}

export function createPasskeyMethods(ctx: BackendContext): PasskeyMethods {
  const {
    now,
    random,
    load,
    save,
    findUser,
    toGrant,
    issueSession,
    requireAuthAt,
    requireStepUp,
    publicPasskey,
    buildOverview,
  } = ctx;

  return {
    beginPasskeyAssertion(purpose, device) {
      const at = now();
      const state = load();
      state.ceremonies = state.ceremonies.filter(
        (entry) => entry.expiresAt > at,
      );
      if (purpose === "step_up") {
        const auth = requireAuthAt(state, at);
        if (!auth.ok) {
          save(state);
          return auth;
        }
        const passkey = state.passkeys
          .filter((entry) => entry.userId === auth.value.user.id)
          .sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))[0];
        if (!passkey) {
          save(state);
          return fail("invalid_request");
        }
        const ceremony: StoredCeremony = {
          id: randomToken("ctc_", 12),
          kind: "passkey_step_up",
          challenge: base64UrlEncode(random(32)),
          userId: auth.value.user.id,
          sessionId: auth.value.session.id,
          passkeyId: passkey.id,
          attempts: 0,
          expiresAt: at + 5 * 60 * 1000,
        };
        state.ceremonies.push(ceremony);
        save(state);
        return ok({
          ceremonyId: ceremony.id,
          challenge: ceremony.challenge,
          expiresAt: ceremony.expiresAt,
        });
      }
      // Discoverable login: pick the most recently used passkey on a verified account.
      const candidates = state.passkeys
        .filter((passkey) => {
          const owner = findUser(state, passkey.userId);
          return owner !== undefined && owner.emailVerified;
        })
        .sort(
          (a, b) =>
            (b.lastUsedAt ?? b.createdAt) - (a.lastUsedAt ?? a.createdAt),
        );
      const chosen = candidates[0];
      if (!chosen) {
        save(state);
        return fail("invalid_credentials");
      }
      const ceremony: StoredCeremony = {
        id: randomToken("ctc_", 12),
        kind: "passkey_login",
        challenge: base64UrlEncode(random(32)),
        userId: chosen.userId,
        sessionId: null,
        passkeyId: chosen.id,
        deviceId: validDeviceId(device?.deviceId) ?? state.deviceId,
        deviceName: sanitizeDeviceName(device?.deviceName),
        attempts: 0,
        expiresAt: at + 5 * 60 * 1000,
      };
      state.ceremonies.push(ceremony);
      save(state);
      return ok({
        ceremonyId: ceremony.id,
        challenge: ceremony.challenge,
        expiresAt: ceremony.expiresAt,
      });
    },

    finishPasskeyAssertion(ceremonyId) {
      const at = now();
      const state = load();
      const index = state.ceremonies.findIndex(
        (entry) =>
          entry.id === ceremonyId &&
          (entry.kind === "passkey_login" || entry.kind === "passkey_step_up"),
      );
      if (index < 0) {
        save(state);
        return fail("invalid_ceremony");
      }
      const ceremony = state.ceremonies[index];
      if (ceremony.expiresAt <= at) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("ceremony_expired");
      }
      if (ceremony.kind === "passkey_step_up") {
        const auth = requireAuthAt(state, at);
        if (!auth.ok) {
          save(state);
          return auth;
        }
        if (
          ceremony.sessionId !== auth.value.session.id ||
          ceremony.userId !== auth.value.user.id
        ) {
          save(state);
          return fail("invalid_ceremony");
        }
        const passkey = state.passkeys.find(
          (entry) =>
            entry.id === ceremony.passkeyId &&
            entry.userId === auth.value.user.id,
        );
        if (!passkey) {
          state.ceremonies.splice(index, 1);
          save(state);
          return fail("invalid_ceremony");
        }
        state.ceremonies.splice(index, 1);
        passkey.lastUsedAt = at;
        auth.value.session.stepUpAt = at;
        save(state);
        const outcome: PasskeyAssertionOutcome = {
          kind: "step_up",
          stepUpExpiresAt: at + STEP_UP_WINDOW_MS,
        };
        return ok(outcome);
      }

      const user = ceremony.userId
        ? findUser(state, ceremony.userId)
        : undefined;
      const passkey = state.passkeys.find(
        (entry) => entry.id === ceremony.passkeyId && entry.userId === user?.id,
      );
      if (!user || !passkey || !user.emailVerified) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("invalid_ceremony");
      }
      state.ceremonies.splice(index, 1);
      passkey.lastUsedAt = at;
      const issued = issueSession(
        state,
        user,
        "passkey",
        true,
        {
          deviceId: ceremony.deviceId ?? state.deviceId,
          deviceName: ceremony.deviceName ?? "",
        },
        at,
      );
      save(state);
      const outcome: PasskeyAssertionOutcome = {
        kind: "session",
        grant: toGrant(state, issued.session, issued.rawToken, user),
      };
      return ok(outcome);
    },

    listPasskeys() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      save(state);
      return ok(
        state.passkeys
          .filter((entry) => entry.userId === auth.value.user.id)
          .map((passkey) => clone(publicPasskey(passkey))),
      );
    },

    beginPasskeyRegistration() {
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
      const count = state.passkeys.filter(
        (entry) => entry.userId === auth.value.user.id,
      ).length;
      if (count >= MAX_PASSKEYS) {
        save(state);
        return fail("passkey_limit");
      }
      const ceremony: StoredCeremony = {
        id: randomToken("ctc_", 12),
        kind: "passkey_register",
        challenge: base64UrlEncode(random(32)),
        userId: auth.value.user.id,
        sessionId: auth.value.session.id,
        attempts: 0,
        expiresAt: at + 5 * 60 * 1000,
      };
      state.ceremonies.push(ceremony);
      save(state);
      return ok({
        ceremonyId: ceremony.id,
        challenge: ceremony.challenge,
        expiresAt: ceremony.expiresAt,
      });
    },

    finishPasskeyRegistration(ceremonyId, nameInput) {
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
      const index = state.ceremonies.findIndex(
        (entry) => entry.id === ceremonyId && entry.kind === "passkey_register",
      );
      if (index < 0) {
        save(state);
        return fail("invalid_ceremony");
      }
      const ceremony = state.ceremonies[index];
      if (ceremony.expiresAt <= at) {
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
      const existing = state.passkeys.filter(
        (entry) => entry.userId === auth.value.user.id,
      );
      if (existing.length >= MAX_PASSKEYS) {
        state.ceremonies.splice(index, 1);
        save(state);
        return fail("passkey_limit");
      }
      const rawName =
        nameInput !== undefined ? nameInput : `Passkey ${existing.length + 1}`;
      const nameCheck = validatePasskeyName(rawName);
      if (!nameCheck.ok) {
        save(state);
        return fail(nameCheck.reason);
      }
      state.ceremonies.splice(index, 1);
      const passkey: StoredPasskey = {
        id: newId("pk_", random),
        userId: auth.value.user.id,
        credentialIdHash: sha256Hex(base64UrlEncode(random(32))),
        name: nameCheck.value.slice(0, PASSKEY_NAME_MAX),
        transports: ["internal"],
        backupEligible: true,
        backupState: false,
        createdAt: at,
        lastUsedAt: null,
      };
      state.passkeys.push(passkey);
      save(state);
      return ok(clone(publicPasskey(passkey)));
    },

    deletePasskey(passkeyId) {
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
      const index = state.passkeys.findIndex(
        (entry) => entry.id === passkeyId && entry.userId === user.id,
      );
      if (index < 0) {
        save(state);
        return fail("not_found");
      }
      const overview = buildOverview(state, user, session, at);
      const remaining = remainingAuthMethodCount(overview, "passkey");
      if (remaining < 1) {
        save(state);
        return fail("last_auth_method");
      }
      state.passkeys.splice(index, 1);
      save(state);
      return ok(null);
    },
  };
}
