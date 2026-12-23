import { AUTH_CODE_TTL_MS } from "../../../core/auth/constants.ts";
import { remainingAuthMethodCount } from "../../../core/auth/flows.ts";
import {
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
} from "../../../core/auth/hash.ts";
import type {
  AuthOutcome,
  AuthResult,
  LinkedIdentity,
  LinkedOutcome,
  OidcIntent,
  OidcProvider,
} from "../../../core/auth/types.ts";
import {
  normalizeDisplayName,
  normalizeEmail,
} from "../../../core/auth/validation.ts";
import { clone, fail, newId, ok, providerById, publicUser } from "./helpers.ts";
import type { BackendContext } from "./runtime.ts";
import {
  MOCK_OIDC_PROVIDERS,
  OIDC_IDENTITY_DOMAIN,
  type StoredOidcState,
  type StoredUser,
} from "./types.ts";

export interface OidcMethods {
  listOidcProviders(): OidcProvider[];
  beginOidcAuth(
    providerId: string,
    intent: OidcIntent,
  ): AuthResult<{ authorizeUrl: string; expiresAt: number }>;
  exchangeAuthCode(
    code: string,
    state: string,
    device: { deviceId?: string; deviceName?: string } | null,
  ): AuthResult<AuthOutcome>;
  beginOidcLink(
    providerId: string,
  ): AuthResult<{ startUrl: string; expiresAt: number }>;
  unlinkOidcIdentity(providerId: string): AuthResult<null>;
  listIdentities(): AuthResult<LinkedIdentity[]>;
}

export function createOidcMethods(ctx: BackendContext): OidcMethods {
  const {
    now,
    random,
    load,
    save,
    findUser,
    findUserByEmail,
    uniqueHandle,
    toGrant,
    issueSession,
    requireAuthAt,
    requireStepUp,
    issueChallenge,
    mfaStatusFor,
  } = ctx;

  return {
    listOidcProviders() {
      return clone(MOCK_OIDC_PROVIDERS as OidcProvider[]);
    },

    beginOidcAuth(providerId, intent) {
      const at = now();
      const state = load();
      const provider = providerById(providerId);
      if (!provider) {
        save(state);
        return fail("oidc_provider_unavailable");
      }
      let userId: string | null = null;
      if (intent === "link") {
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
        userId = auth.value.user.id;
      }
      state.oidcStates = state.oidcStates.filter(
        (entry) => entry.expiresAt > at,
      );
      state.authCodes = state.authCodes.filter(
        (entry) => entry.expiresAt > at && entry.usedAt === null,
      );
      const oidcState: StoredOidcState = {
        state: randomToken("cts_", 16),
        providerId,
        intent,
        userId,
        expiresAt: at + 10 * 60 * 1000,
      };
      const code = randomToken("cta_", 24);
      const expiresAt = at + AUTH_CODE_TTL_MS;
      state.oidcStates.push(oidcState);
      state.authCodes.push({
        codeHash: sha256Hex(code),
        userId,
        providerId,
        intent,
        expiresAt,
        usedAt: null,
      });
      save(state);
      const authorizeUrl =
        `/auth/callback/#provider=${encodeURIComponent(providerId)}` +
        `&code=${encodeURIComponent(code)}&state=${encodeURIComponent(oidcState.state)}&intent=${intent}`;
      return ok({ authorizeUrl, expiresAt });
    },

    exchangeAuthCode(code, oidcState, device) {
      const at = now();
      const state = load();
      const codeHash = sha256Hex(code);
      const codeRecord = state.authCodes.find((entry) =>
        timingSafeEqualHex(entry.codeHash, codeHash),
      );
      if (
        !codeRecord ||
        codeRecord.usedAt !== null ||
        codeRecord.expiresAt <= at
      ) {
        save(state);
        return fail("invalid_grant");
      }
      const stateRecord = state.oidcStates.find(
        (entry) => entry.state === oidcState,
      );
      if (
        !stateRecord ||
        stateRecord.expiresAt <= at ||
        stateRecord.providerId !== codeRecord.providerId ||
        stateRecord.intent !== codeRecord.intent
      ) {
        save(state);
        return fail("invalid_grant");
      }
      codeRecord.usedAt = at;
      state.oidcStates = state.oidcStates.filter(
        (entry) => entry !== stateRecord,
      );

      const provider = providerById(codeRecord.providerId);
      if (!provider) {
        save(state);
        return fail("oidc_provider_unavailable");
      }
      const providerEmail = `${provider.id}.member@${OIDC_IDENTITY_DOMAIN}`;
      const email = normalizeEmail(providerEmail);

      if (codeRecord.intent === "link") {
        const user = codeRecord.userId
          ? findUser(state, codeRecord.userId)
          : undefined;
        if (!user) {
          save(state);
          return fail("unauthenticated");
        }
        const existing = state.identities.find(
          (identity) =>
            identity.provider === provider.id && identity.userId !== user.id,
        );
        const own = state.identities.find(
          (identity) =>
            identity.provider === provider.id && identity.userId === user.id,
        );
        if (existing || own) {
          save(state);
          return fail("identity_linked_elsewhere");
        }
        state.identities.push({
          provider: provider.id,
          displayName: provider.displayName,
          email,
          emailVerified: true,
          createdAt: at,
          userId: user.id,
        });
        save(state);
        const linked: LinkedOutcome = {
          kind: "linked",
          provider: provider.id,
          displayName: provider.displayName,
        };
        return ok(linked);
      }

      let user: StoredUser | undefined;
      const identity = state.identities.find(
        (entry) => entry.provider === provider.id,
      );
      if (identity) {
        user = findUser(state, identity.userId);
        if (!user) {
          save(state);
          return fail("oidc_provider_unavailable");
        }
      } else {
        const sameEmail = findUserByEmail(state, email);
        if (sameEmail && !sameEmail.emailVerified) {
          save(state);
          return fail("oidc_link_required");
        }
        if (sameEmail) {
          user = sameEmail;
        } else {
          user = {
            id: newId("usr_", random, 16),
            email,
            handle: uniqueHandle(state, `${provider.id}_member`),
            displayName: normalizeDisplayName(`${provider.displayName} member`),
            emailVerified: true,
            createdAt: at,
            passwordHash: null,
            passwordSalt: null,
          };
          state.users.push(user);
        }
        state.identities.push({
          provider: provider.id,
          displayName: provider.displayName,
          email,
          emailVerified: true,
          createdAt: at,
          userId: user.id,
        });
      }

      if (state.totp[user.id]) {
        const challenge = issueChallenge(state, user, "oidc", at);
        save(state);
        return ok({ kind: "mfa", challenge });
      }
      const issued = issueSession(state, user, "oidc", false, device, at);
      save(state);
      return ok({
        kind: "session",
        grant: toGrant(state, issued.session, issued.rawToken, user),
      });
    },

    beginOidcLink(providerId) {
      const at = now();
      const state = load();
      const provider = providerById(providerId);
      if (!provider) {
        save(state);
        return fail("oidc_provider_unavailable");
      }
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
      const own = state.identities.find(
        (identity) =>
          identity.provider === provider.id &&
          identity.userId === auth.value.user.id,
      );
      if (own) {
        save(state);
        return fail("identity_linked_elsewhere");
      }
      const other = state.identities.find(
        (identity) =>
          identity.provider === provider.id &&
          identity.userId !== auth.value.user.id,
      );
      if (other) {
        save(state);
        return fail("identity_linked_elsewhere");
      }
      const oidcState: StoredOidcState = {
        state: randomToken("cts_", 16),
        providerId,
        intent: "link",
        userId: auth.value.user.id,
        expiresAt: at + 10 * 60 * 1000,
      };
      const code = randomToken("cta_", 24);
      const expiresAt = at + AUTH_CODE_TTL_MS;
      state.oidcStates.push(oidcState);
      state.authCodes.push({
        codeHash: sha256Hex(code),
        userId: auth.value.user.id,
        providerId,
        intent: "link",
        expiresAt,
        usedAt: null,
      });
      save(state);
      const startUrl =
        `/auth/callback/#provider=${encodeURIComponent(providerId)}` +
        `&code=${encodeURIComponent(code)}&state=${encodeURIComponent(oidcState.state)}&intent=link`;
      return ok({ startUrl, expiresAt });
    },

    unlinkOidcIdentity(providerId) {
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
      const index = state.identities.findIndex(
        (identity) =>
          identity.provider === providerId && identity.userId === user.id,
      );
      if (index < 0) {
        save(state);
        return fail("identity_not_linked");
      }
      const providerCount = state.identities.filter(
        (identity) => identity.userId === user.id,
      ).length;
      const remaining = remainingAuthMethodCount(
        {
          user: publicUser(user),
          hasPassword: user.passwordHash !== null,
          mfa: mfaStatusFor(state, auth.value.session, user.id),
          passkeys: state.passkeys.filter((entry) => entry.userId === user.id),
          sessions: [],
          identities: state.identities.filter(
            (identity) => identity.userId === user.id,
          ),
          providers: [...MOCK_OIDC_PROVIDERS],
          stepUpExpiresAt: null,
        },
        "oidc",
      );
      if (providerCount <= 1 && remaining < 1) {
        save(state);
        return fail("last_auth_method");
      }
      state.identities.splice(index, 1);
      save(state);
      return ok(null);
    },

    listIdentities() {
      const at = now();
      const state = load();
      const auth = requireAuthAt(state, at);
      if (!auth.ok) {
        save(state);
        return auth;
      }
      save(state);
      return ok(
        state.identities
          .filter((identity) => identity.userId === auth.value.user.id)
          .map((identity) =>
            clone({
              provider: identity.provider,
              displayName: identity.displayName,
              email: identity.email,
              emailVerified: identity.emailVerified,
              createdAt: identity.createdAt,
            }),
          ),
      );
    },
  };
}
