import { apiErrors, validateTotpCode } from "../../../core/api/index.ts";
import type {
  AuthResult,
  DisableTotpRequest,
  EmptyResponse,
  MfaMethod,
  StepUpRequest,
  StepUpResponse,
} from "../../../core/api/types.ts";
import { DEMO_TOTP_CODE } from "./types.ts";
import { iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const mfaMethods = {
  async completeMfa(req: {
    challengeToken: string;
    method: MfaMethod;
    code: string;
  }): Promise<AuthResult> {
    await this.arrive();
    const challenge = this.state.mfaChallenges[req.challengeToken];
    if (!challenge || challenge.expiresAtMs < this.nowMs()) {
      throw apiErrors.invalidCode(
        "MFA challenge is invalid or expired",
        "challengeToken",
      );
    }
    if (!challenge.methods.includes(req.method)) {
      throw apiErrors.invalidCode("MFA method is not available", "method");
    }
    const user = this.state.users[challenge.userId];
    if (!user) throw apiErrors.invalidCredentials();
    let valid = false;
    if (req.method === "totp") {
      valid =
        validateTotpCode(req.code ?? "") === null &&
        req.code === DEMO_TOTP_CODE;
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.code ?? "");
      if (index >= 0) {
        codes.splice(index, 1);
        this.state.recoveryCodes[user.id] = codes;
        valid = true;
      }
    }
    if (!valid) throw apiErrors.invalidCode("Code is incorrect", "code");
    delete this.state.mfaChallenges[req.challengeToken];
    const session = this.createSession(
      user,
      "password",
      "mfa-device",
      "Verified device",
      true,
    );
    this.persist();
    return { session };
  },

  async getMfaStatus(): Promise<{
    totpEnabled: boolean;
    recoveryCodesRemaining: number;
    stepUpExpiresAt?: string;
  }> {
    await this.arrive();
    const user = this.requireUser();
    return {
      totpEnabled: !!user.mfaEnabled,
      recoveryCodesRemaining: (this.state.recoveryCodes[user.id] ?? []).length,
    };
  },

  async beginTotpEnrollment(): Promise<{
    ceremonyId: string;
    otpauthUri: string;
    secretBase32: string;
    expiresAt: string;
  }> {
    await this.arrive();
    const user = this.requireUser();
    const ceremonyId = this.nextId("totp");
    const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
    const secretBase32 = "JBSWY3DPEHPK3PXP";
    this.state.ceremonies[ceremonyId] = {
      kind: "totp-enroll",
      userId: user.id,
      expiresAtMs,
      secret: secretBase32,
    };
    this.persist();
    return {
      ceremonyId,
      otpauthUri: `otpauth://totp/Chat:${encodeURIComponent(user.email ?? user.handle)}?secret=${secretBase32}&issuer=Chat`,
      secretBase32,
      expiresAt: iso(expiresAtMs),
    };
  },

  async confirmTotpEnrollment(req: {
    ceremonyId: string;
    code: string;
  }): Promise<{ recoveryCodes: string[] }> {
    await this.arrive();
    const user = this.requireUser();
    const ceremony = this.state.ceremonies[req.ceremonyId];
    if (
      !ceremony ||
      ceremony.kind !== "totp-enroll" ||
      ceremony.userId !== user.id ||
      ceremony.expiresAtMs < this.nowMs()
    ) {
      throw apiErrors.invalidCode(
        "Enrollment is invalid or expired",
        "ceremonyId",
      );
    }
    if (req.code !== DEMO_TOTP_CODE)
      throw apiErrors.invalidCode("Code is incorrect", "code");
    delete this.state.ceremonies[req.ceremonyId];
    user.mfaEnabled = true;
    const recoveryCodes = Array.from(
      { length: 10 },
      (_, index) => `recovery-${String(index + 1).padStart(4, "0")}`,
    );
    this.state.recoveryCodes[user.id] = [...recoveryCodes];
    this.persist();
    return { recoveryCodes };
  },

  async disableTotp(req: DisableTotpRequest): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    if (!user.mfaEnabled) return {};
    if (req.method === "totp") {
      if (req.code !== DEMO_TOTP_CODE)
        throw apiErrors.invalidCode("Code is incorrect", "code");
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.code ?? "");
      if (index < 0)
        throw apiErrors.invalidCode("Recovery code is incorrect", "code");
      codes.splice(index, 1);
      this.state.recoveryCodes[user.id] = codes;
    }
    user.mfaEnabled = false;
    delete this.state.recoveryCodes[user.id];
    this.persist();
    return {};
  },

  async regenerateRecoveryCodes(req: {
    method: MfaMethod;
    code: string;
  }): Promise<{ recoveryCodes: string[] }> {
    await this.arrive();
    const user = this.requireUser();
    if (!user.mfaEnabled)
      throw apiErrors.invalidArgument("TOTP is not enabled", "method");
    if (req.method === "totp") {
      if (req.code !== DEMO_TOTP_CODE)
        throw apiErrors.invalidCode("Code is incorrect", "code");
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.code ?? "");
      if (index < 0)
        throw apiErrors.invalidCode("Recovery code is incorrect", "code");
    }
    const recoveryCodes = Array.from(
      { length: 10 },
      (_, index) => `recovery-${String(index + 11).padStart(4, "0")}`,
    );
    this.state.recoveryCodes[user.id] = [...recoveryCodes];
    this.persist();
    return { recoveryCodes };
  },

  async stepUp(req: StepUpRequest): Promise<StepUpResponse> {
    await this.arrive();
    const user = this.requireUser();
    let ok = false;
    if (req.proof.kind === "password") {
      const credential = user.email
        ? this.state.credentials[user.email]
        : undefined;
      ok = !!credential && credential.password === req.proof.password;
    } else if (req.proof.kind === "totp") {
      ok = req.proof.code === DEMO_TOTP_CODE;
    } else {
      const codes = this.state.recoveryCodes[user.id] ?? [];
      const index = codes.indexOf(req.proof.code);
      if (index >= 0) {
        codes.splice(index, 1);
        this.state.recoveryCodes[user.id] = codes;
        ok = true;
      }
    }
    if (!ok) throw apiErrors.invalidCode("Verification failed");
    this.persist();
    return { stepUpExpiresAt: iso(this.nowMs() + 300_000) };
  },
} satisfies ThisType<MockBackendInternal>;
