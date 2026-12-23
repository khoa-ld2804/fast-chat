import {
  ChatApiError,
  apiErrors,
  normalizeEmail,
  validateDeviceId,
  validateDisplayName,
  validateEmail,
  validateHandle,
  validatePassword,
} from "../../../core/api/index.ts";
import type {
  AuthResult,
  EmptyResponse,
  LoginEmailRequest,
  MfaChallenge,
  RegisterEmailRequest,
  ResetPasswordRequest,
} from "../../../core/api/types.ts";
import { iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const authMethods = {
  /* ---------------- AuthService ---------------- */

  async registerEmail(
    req: RegisterEmailRequest,
  ): Promise<{ userId?: string; verificationToken?: string }> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    const emailError = validateEmail(email);
    if (emailError) throw apiErrors.invalidArgument(emailError, "email");
    const passwordError = validatePassword(req.password ?? "");
    if (passwordError)
      throw apiErrors.invalidArgument(passwordError, "password");
    const handle = (req.handle ?? "").trim().toLowerCase();
    const handleError = validateHandle(handle);
    if (handleError) throw apiErrors.invalidArgument(handleError, "handle");
    const displayName = req.displayName ?? handle;
    const nameError = validateDisplayName(displayName);
    if (nameError) throw apiErrors.invalidArgument(nameError, "displayName");
    if (this.state.emailIndex[email]) {
      throw new ChatApiError(
        "already_exists",
        "An account with this email already exists",
        {
          field: "email",
        },
      );
    }
    if (Object.values(this.state.users).some((u) => u.handle === handle)) {
      throw new ChatApiError("already_exists", "Handle is already taken", {
        field: "handle",
      });
    }
    const userId = this.nextId("user");
    const now = this.nowMs();
    this.state.users[userId] = {
      id: userId,
      handle,
      displayName: displayName.trim(),
      email,
      emailVerified: false,
      mfaEnabled: false,
      presence: "offline",
      createdAt: iso(now),
    };
    this.state.credentials[email] = { userId, password: req.password };
    this.state.emailIndex[email] = userId;
    const token = `verify_${this.nextId("tok")}`;
    this.state.verifications[token] = {
      userId,
      email,
      expiresAtMs: now + 24 * 60 * 60 * 1000,
    };
    this.persist();
    return { userId, verificationToken: token };
  },

  async loginEmail(req: LoginEmailRequest): Promise<AuthResult> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    if (validateEmail(email)) throw apiErrors.invalidCredentials();
    const deviceError = validateDeviceId(req.deviceId ?? "");
    if (deviceError) throw apiErrors.invalidArgument(deviceError, "deviceId");
    const credential = this.state.credentials[email];
    if (!credential || credential.password !== req.password) {
      throw apiErrors.invalidCredentials();
    }
    const user = this.state.users[credential.userId];
    if (!user) throw apiErrors.invalidCredentials();
    if (!user.emailVerified) throw apiErrors.emailNotVerified();
    if (user.mfaEnabled) {
      const challengeToken = `mfa_${this.nextId("chal")}`;
      const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
      const challenge: MfaChallenge = {
        challengeToken,
        expiresAt: iso(expiresAtMs),
        methods: ["totp", "recovery_code"],
      };
      this.state.mfaChallenges[challengeToken] = {
        userId: user.id,
        expiresAtMs,
        methods: challenge.methods,
      };
      this.persist();
      return { mfa: challenge };
    }
    const session = this.createSession(
      user,
      "password",
      req.deviceId,
      req.deviceName,
      false,
    );
    this.persist();
    return { session };
  },

  async verifyEmail(req: { token: string }): Promise<{ userId?: string }> {
    await this.arrive();
    const token = req.token ?? "";
    const entry = this.state.verifications[token];
    if (!entry)
      throw apiErrors.invalidArgument(
        "Verification link is invalid or expired",
        "token",
      );
    if (entry.expiresAtMs < this.nowMs()) {
      delete this.state.verifications[token];
      this.persist();
      throw apiErrors.invalidArgument(
        "Verification link is invalid or expired",
        "token",
      );
    }
    const user = this.state.users[entry.userId];
    if (user) {
      user.emailVerified = true;
    }
    delete this.state.verifications[token];
    this.persist();
    return { userId: entry.userId };
  },

  async resendVerificationEmail(req: {
    email: string;
  }): Promise<{ verificationToken?: string }> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    const userId = this.state.emailIndex[email];
    const user = userId ? this.state.users[userId] : undefined;
    if (!user || user.emailVerified) return {};
    for (const [key, entry] of Object.entries(this.state.verifications)) {
      if (entry.email === email) delete this.state.verifications[key];
    }
    const token = `verify_${this.nextId("tok")}`;
    this.state.verifications[token] = {
      userId,
      email,
      expiresAtMs: this.nowMs() + 24 * 60 * 60 * 1000,
    };
    this.persist();
    return { verificationToken: token };
  },

  async requestPasswordReset(req: {
    email: string;
  }): Promise<{ resetToken?: string }> {
    await this.arrive();
    const email = normalizeEmail(req.email ?? "");
    const userId = this.state.emailIndex[email];
    if (!userId) return {};
    for (const [key, entry] of Object.entries(this.state.passwordResets)) {
      if (entry.userId === userId) delete this.state.passwordResets[key];
    }
    const token = `reset_${this.nextId("tok")}`;
    this.state.passwordResets[token] = {
      userId,
      expiresAtMs: this.nowMs() + 30 * 60 * 1000,
    };
    this.persist();
    return { resetToken: token };
  },

  async resetPassword(req: ResetPasswordRequest): Promise<EmptyResponse> {
    await this.arrive();
    const passwordError = validatePassword(req.newPassword ?? "");
    if (passwordError)
      throw apiErrors.invalidArgument(passwordError, "newPassword");
    const entry = this.state.passwordResets[req.token ?? ""];
    if (!entry || entry.expiresAtMs < this.nowMs()) {
      throw apiErrors.invalidArgument(
        "Reset link is invalid or expired",
        "token",
      );
    }
    const user = this.state.users[entry.userId];
    if (!user?.email) throw apiErrors.notFound("Account not found");
    this.state.credentials[user.email] = {
      userId: user.id,
      password: req.newPassword,
    };
    delete this.state.passwordResets[req.token];
    this.persist();
    return {};
  },

  async changePassword(req: {
    currentPassword: string;
    newPassword: string;
  }): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    const passwordError = validatePassword(req.newPassword ?? "");
    if (passwordError)
      throw apiErrors.invalidArgument(passwordError, "newPassword");
    if (!user.email) throw apiErrors.notFound("Account not found");
    const credential = this.state.credentials[user.email];
    if (!credential || credential.password !== req.currentPassword) {
      throw apiErrors.invalidArgument(
        "Current password is incorrect",
        "currentPassword",
      );
    }
    credential.password = req.newPassword;
    this.persist();
    return {};
  },
} satisfies ThisType<MockBackendInternal>;
