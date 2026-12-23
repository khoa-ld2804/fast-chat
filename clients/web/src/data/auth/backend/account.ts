import {
  EMAIL_TOKEN_TTL_MS,
  LOGIN_FAILURE_WINDOW_MS,
  PASSWORD_MAX_BYTES,
  RESET_TOKEN_TTL_MS,
  STEP_UP_WINDOW_MS,
} from "../../../core/auth/constants.ts";
import {
  loginFailureDelayMs,
  makeDeviceId,
  validateRegistration,
  type FieldError,
} from "../../../core/auth/flows.ts";
import {
  randomToken,
  sha256Hex,
  timingSafeEqualHex,
  utf8Bytes,
} from "../../../core/auth/hash.ts";
import type {
  AuthMe,
  AuthResult,
  AuthUser,
  LoginOutcome,
  RegistrationInput,
} from "../../../core/auth/types.ts";
import {
  normalizeEmail,
  validateEmail,
  validatePassword,
} from "../../../core/auth/validation.ts";
import {
  fail,
  hashPassword,
  makeSalt,
  newId,
  ok,
  publicUser,
  validDeviceId,
} from "./helpers.ts";
import type { BackendContext } from "./runtime.ts";
import type { StoredUser } from "./types.ts";

export interface AccountMethods {
  ensureDeviceId(): string;
  registerEmail(
    input: RegistrationInput,
  ): AuthResult<{ fieldErrors?: FieldError[] }>;
  loginEmail(
    email: string,
    password: string,
    device: { deviceId?: string; deviceName?: string },
  ): AuthResult<LoginOutcome>;
  resume(token: string): AuthResult<AuthMe>;
  verifyEmail(token: string): AuthResult<AuthUser>;
  resendVerificationEmail(email: string): AuthResult<null>;
  requestPasswordReset(email: string): AuthResult<null>;
  resetPassword(token: string, newPassword: string): AuthResult<null>;
  changePassword(
    currentPassword: string,
    newPassword: string,
  ): AuthResult<null>;
}

export function createAccountMethods(ctx: BackendContext): AccountMethods {
  const {
    now,
    random,
    load,
    save,
    findUser,
    findUserByEmail,
    queueMail,
    queueSecurityNotice,
    issueEmailToken,
    findEmailToken,
    sessionInfo,
    toGrant,
    revokeOtherSessions,
    issueSession,
    requireAuthAt,
    requireStepUp,
    issueChallenge,
  } = ctx;

  return {
    ensureDeviceId() {
      const state = load();
      if (!validDeviceId(state.deviceId)) {
        state.deviceId = makeDeviceId(random);
        save(state);
      }
      return state.deviceId;
    },

    registerEmail(input) {
      const at = now();
      const state = load();
      const validation = validateRegistration(input);
      if (!validation.ok) {
        save(state);
        return fail(validation.first.reason, { attemptsRemaining: undefined });
      }
      const data = validation.value;
      // Email and handle uniqueness are deliberately not disclosed (docs/12 §3.1).
      const emailTaken = state.users.some(
        (user) => user.email === data.email || user.handle === data.handle,
      );
      if (emailTaken) {
        save(state);
        return ok({});
      }
      const user: StoredUser = {
        id: newId("usr_", random, 16),
        email: data.email,
        handle: data.handle,
        displayName: data.displayName,
        emailVerified: false,
        createdAt: at,
        passwordHash: "",
        passwordSalt: "",
      };
      const salt = makeSalt(random);
      user.passwordSalt = salt;
      user.passwordHash = hashPassword(data.password, salt);
      state.users.push(user);

      const token = randomToken("ctv1_", 32);
      issueEmailToken(
        state,
        user.id,
        "verify_email",
        token,
        EMAIL_TOKEN_TTL_MS,
        at,
      );
      queueMail(
        state,
        {
          kind: "verify_email",
          to: user.email,
          subject: "Verify your email for Fast Chat",
          link: `/verify-email/#token=${token}`,
          expiresAt: at + EMAIL_TOKEN_TTL_MS,
        },
        at,
      );
      save(state);
      return ok({});
    },

    loginEmail(emailInput, password, device) {
      const at = now();
      const state = load();
      const email = normalizeEmail(emailInput);
      const emailCheck = validateEmail(emailInput);
      if (
        !emailCheck.ok ||
        utf8Bytes(password).byteLength > PASSWORD_MAX_BYTES
      ) {
        save(state);
        return fail("invalid_credentials");
      }
      const user = findUserByEmail(state, email);
      const emailHash = sha256Hex(email);
      state.loginFailures = state.loginFailures.filter(
        (entry) => at - entry.firstAt < LOGIN_FAILURE_WINDOW_MS,
      );
      const failure = state.loginFailures.find(
        (entry) => entry.emailHash === emailHash,
      );
      const failures = failure?.count ?? 0;
      const delay = loginFailureDelayMs(failures);
      if (failure && delay > 0) {
        const readyAt = (failure.lastAttemptAt || failure.firstAt) + delay;
        if (at < readyAt) {
          save(state);
          return fail("rate_limited", { retryAfterMs: readyAt - at });
        }
      }

      const passwordOk =
        user !== undefined &&
        user.passwordHash !== null &&
        user.passwordSalt !== null &&
        timingSafeEqualHex(
          user.passwordHash,
          hashPassword(password, user.passwordSalt),
        );
      if (!user || !passwordOk) {
        if (failure) {
          failure.count += 1;
          failure.lastAttemptAt = at;
        } else {
          state.loginFailures.push({
            emailHash,
            count: 1,
            firstAt: at,
            lastAttemptAt: at,
          });
        }
        save(state);
        return fail("invalid_credentials");
      }
      if (!user.emailVerified) {
        save(state);
        return fail("email_not_verified");
      }

      // Clear failures on successful proof.
      state.loginFailures = state.loginFailures.filter(
        (entry) => entry.emailHash !== emailHash,
      );
      if (state.totp[user.id]) {
        const challenge = issueChallenge(state, user, "password", at);
        save(state);
        return ok({ kind: "mfa", challenge });
      }
      const issued = issueSession(state, user, "password", false, device, at);
      const grant = toGrant(state, issued.session, issued.rawToken, user);
      save(state);
      return ok({ kind: "session", grant });
    },

    resume(token) {
      const at = now();
      const state = load();
      if (!token) {
        save(state);
        return fail("unauthenticated");
      }
      const hash = sha256Hex(token);
      const session = state.sessions.find((entry) =>
        timingSafeEqualHex(entry.tokenHash, hash),
      );
      if (!session) {
        state.activeTokenHash = null;
        save(state);
        return fail("unauthenticated");
      }
      if (session.revokedAt !== null) {
        state.activeTokenHash = null;
        save(state);
        return fail("session_revoked");
      }
      if (session.expiresAt <= at) {
        state.activeTokenHash = null;
        save(state);
        return fail("session_expired");
      }
      const user = findUser(state, session.userId);
      if (!user) {
        state.activeTokenHash = null;
        save(state);
        return fail("unauthenticated");
      }
      state.activeTokenHash = hash;
      session.lastUsedAt = at;
      const me: AuthMe = {
        user: publicUser(user),
        session: sessionInfo(state, session),
        authMethod: session.authMethod,
        mfaVerified: session.mfaVerified,
        expiresAt: session.expiresAt,
        stepUpExpiresAt: session.stepUpAt + STEP_UP_WINDOW_MS,
      };
      save(state);
      return ok(me);
    },

    verifyEmail(token) {
      const at = now();
      const state = load();
      const tokenRecord = findEmailToken(state, token, "verify_email", at);
      if (!tokenRecord) {
        save(state);
        return fail("invalid_token");
      }
      const user = findUser(state, tokenRecord.userId);
      if (!user) {
        save(state);
        return fail("invalid_token");
      }
      tokenRecord.usedAt = at;
      user.emailVerified = true;
      save(state);
      return ok(publicUser(user));
    },

    resendVerificationEmail(emailInput) {
      const at = now();
      const state = load();
      const email = normalizeEmail(emailInput);
      if (!validateEmail(emailInput).ok) {
        save(state);
        return fail("invalid_email");
      }
      const user = findUserByEmail(state, email);
      if (user && !user.emailVerified) {
        const token = randomToken("ctv1_", 32);
        issueEmailToken(
          state,
          user.id,
          "verify_email",
          token,
          EMAIL_TOKEN_TTL_MS,
          at,
        );
        queueMail(
          state,
          {
            kind: "verify_email",
            to: user.email,
            subject: "Verify your email for Fast Chat",
            link: `/verify-email/#token=${token}`,
            expiresAt: at + EMAIL_TOKEN_TTL_MS,
          },
          at,
        );
      }
      save(state);
      return ok(null);
    },

    requestPasswordReset(emailInput) {
      const at = now();
      const state = load();
      const email = normalizeEmail(emailInput);
      if (!validateEmail(emailInput).ok) {
        save(state);
        return fail("invalid_email");
      }
      const user = findUserByEmail(state, email);
      if (user && user.passwordHash !== null) {
        const token = randomToken("ctp1_", 32);
        issueEmailToken(
          state,
          user.id,
          "reset_password",
          token,
          RESET_TOKEN_TTL_MS,
          at,
        );
        queueMail(
          state,
          {
            kind: "reset_password",
            to: user.email,
            subject: "Reset your Fast Chat password",
            link: `/reset-password/#token=${token}&email=${encodeURIComponent(user.email)}`,
            expiresAt: at + RESET_TOKEN_TTL_MS,
          },
          at,
        );
      }
      save(state);
      return ok(null);
    },

    resetPassword(token, newPassword) {
      const at = now();
      const state = load();
      const passwordCheck = validatePassword(newPassword);
      if (!passwordCheck.ok) {
        save(state);
        return fail("invalid_password");
      }
      const tokenRecord = findEmailToken(state, token, "reset_password", at);
      if (!tokenRecord) {
        save(state);
        return fail("invalid_token");
      }
      const user = findUser(state, tokenRecord.userId);
      if (!user) {
        save(state);
        return fail("invalid_token");
      }
      tokenRecord.usedAt = at;
      const salt = makeSalt(random);
      user.passwordSalt = salt;
      user.passwordHash = hashPassword(newPassword, salt);
      // Password reset revokes every session but does not touch TOTP.
      revokeOtherSessions(state, user.id, null, at);
      if (state.activeTokenHash) {
        const active = state.sessions.find(
          (entry) => entry.tokenHash === state.activeTokenHash,
        );
        if (active?.userId === user.id) state.activeTokenHash = null;
      }
      queueSecurityNotice(state, user, "Your Fast Chat password was reset", at);
      save(state);
      return ok(null);
    },

    changePassword(currentPassword, newPassword) {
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
      // Accounts with no password yet (OIDC/passkey-only) may add one from a fresh
      // step-up session; existing passwords always require the current value.
      if (user.passwordHash !== null && user.passwordSalt !== null) {
        if (
          !timingSafeEqualHex(
            user.passwordHash,
            hashPassword(currentPassword, user.passwordSalt),
          )
        ) {
          save(state);
          return fail("invalid_credentials");
        }
      }
      const passwordCheck = validatePassword(newPassword);
      if (!passwordCheck.ok) {
        save(state);
        return fail("invalid_password");
      }
      const salt = makeSalt(random);
      user.passwordSalt = salt;
      user.passwordHash = hashPassword(newPassword, salt);
      revokeOtherSessions(state, user.id, session.id, at);
      queueSecurityNotice(
        state,
        user,
        "Your Fast Chat password was changed",
        at,
      );
      save(state);
      return ok(null);
    },
  };
}
