import { apiErrors, validateDeviceId } from "../../../core/api/index.ts";
import type {
  AuthResult,
  DeletePasskeyRequest,
  EmptyResponse,
  FinishPasskeyAssertionRequest,
  FinishPasskeyRegistrationRequest,
  PasskeyAssertionResult,
  PasskeyInfo,
} from "../../../core/api/types.ts";
import { DEMO_EMAIL } from "./types.ts";
import { clone, isRecord, iso } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const passkeyMethods = {
  async beginPasskeyRegistration(req: { name?: string } = {}): Promise<{
    ceremonyId: string;
    publicKeyOptionsJson: string;
    expiresAt: string;
  }> {
    await this.arrive();
    const user = this.requireUser();
    const ceremonyId = this.nextId("pkreg");
    const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
    const name = req.name?.trim() || "Passkey";
    this.state.ceremonies[ceremonyId] = {
      kind: "passkey-register",
      userId: user.id,
      name,
      expiresAtMs,
    };
    this.persist();
    return {
      ceremonyId,
      publicKeyOptionsJson: JSON.stringify({
        rp: { name: "Chat", id: "mock.chat.local" },
        user: {
          id: user.id,
          name: user.email ?? user.handle,
          displayName: user.displayName,
        },
        challenge: ceremonyId,
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      }),
      expiresAt: iso(expiresAtMs),
    };
  },

  async finishPasskeyRegistration(
    req: FinishPasskeyRegistrationRequest,
  ): Promise<PasskeyInfo> {
    await this.arrive();
    const user = this.requireUser();
    const ceremony = this.state.ceremonies[req.ceremonyId];
    if (
      !ceremony ||
      ceremony.kind !== "passkey-register" ||
      ceremony.userId !== user.id ||
      ceremony.expiresAtMs < this.nowMs()
    ) {
      throw apiErrors.invalidCode(
        "Passkey ceremony is invalid or expired",
        "ceremonyId",
      );
    }
    let parsed: Record<string, unknown> | null = null;
    try {
      const value = JSON.parse(req.credentialJson);
      if (isRecord(value)) parsed = value;
    } catch {
      parsed = null;
    }
    if (!parsed)
      throw apiErrors.invalidArgument(
        "Invalid credential payload",
        "credentialJson",
      );
    delete this.state.ceremonies[req.ceremonyId];
    const passkey: PasskeyInfo = {
      id: `pk-${this.nextId("pk")}`,
      name: req.name?.trim() || ceremony.name || "Passkey",
      transports: ["internal"],
      backupEligible: true,
      backupState: false,
      createdAt: iso(this.nowMs()),
    };
    const list = this.state.passkeys[user.id] ?? [];
    this.state.passkeys[user.id] = [...list, passkey];
    this.persist();
    return clone(passkey);
  },

  async beginPasskeyAssertion(req: {
    purpose?: "login" | "step_up";
    deviceId?: string;
    deviceName?: string;
  }): Promise<{
    ceremonyId: string;
    publicKeyOptionsJson: string;
    expiresAt: string;
  }> {
    await this.arrive();
    const purpose = req.purpose ?? "login";
    let userId: string | undefined;
    if (purpose === "step_up") {
      userId = this.requireUserId();
    } else {
      const deviceError = validateDeviceId(req.deviceId ?? "");
      if (deviceError) throw apiErrors.invalidArgument(deviceError, "deviceId");
      userId = this.state.emailIndex[DEMO_EMAIL] ?? "alex";
    }
    const ceremonyId = this.nextId("pkassert");
    const expiresAtMs = this.nowMs() + 5 * 60 * 1000;
    this.state.ceremonies[ceremonyId] = {
      kind: "passkey-assert",
      userId,
      purpose,
      expiresAtMs,
      name: req.deviceName,
    };
    this.persist();
    return {
      ceremonyId,
      publicKeyOptionsJson: JSON.stringify({
        challenge: ceremonyId,
        allowCredentials: [],
        rpId: "mock.chat.local",
      }),
      expiresAt: iso(expiresAtMs),
    };
  },

  async finishPasskeyAssertion(
    req: FinishPasskeyAssertionRequest,
  ): Promise<PasskeyAssertionResult> {
    await this.arrive();
    const ceremony = this.state.ceremonies[req.ceremonyId];
    if (
      !ceremony ||
      ceremony.kind !== "passkey-assert" ||
      ceremony.expiresAtMs < this.nowMs()
    ) {
      throw apiErrors.invalidCode(
        "Passkey ceremony is invalid or expired",
        "ceremonyId",
      );
    }
    if (!req.credentialJson) {
      throw apiErrors.invalidArgument(
        "Credential payload is required",
        "credentialJson",
      );
    }
    delete this.state.ceremonies[req.ceremonyId];
    if (ceremony.purpose === "step_up") {
      const userId = this.requireUserId();
      if (ceremony.userId && ceremony.userId !== userId)
        throw apiErrors.permissionDenied();
      this.persist();
      return { stepUp: { stepUpExpiresAt: iso(this.nowMs() + 300_000) } };
    }
    const user =
      this.state.users[
        ceremony.userId ?? this.state.emailIndex[DEMO_EMAIL] ?? "alex"
      ];
    if (!user) throw apiErrors.invalidCredentials();
    const session = this.createSession(
      user,
      "passkey",
      "passkey-device",
      ceremony.name ?? "Passkey device",
      true,
    );
    this.persist();
    return { auth: { session } };
  },

  async listPasskeys(): Promise<{ passkeys: PasskeyInfo[] }> {
    await this.arrive();
    const user = this.requireUser();
    return { passkeys: clone(this.state.passkeys[user.id] ?? []) };
  },

  async deletePasskey(req: DeletePasskeyRequest): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    const list = this.state.passkeys[user.id] ?? [];
    if (!list.some((passkey) => passkey.id === req.passkeyId)) {
      throw apiErrors.notFound("Passkey not found");
    }
    this.state.passkeys[user.id] = list.filter(
      (passkey) => passkey.id !== req.passkeyId,
    );
    this.persist();
    return {};
  },

  async listOidcProviders(): Promise<{
    providers: { id: string; displayName: string }[];
  }> {
    await this.arrive();
    return {
      providers: [
        { id: "github", displayName: "GitHub" },
        { id: "google", displayName: "Google" },
      ],
    };
  },

  async exchangeAuthCode(req: {
    code: string;
    deviceId: string;
    deviceName?: string;
  }): Promise<AuthResult> {
    await this.arrive();
    if (!req.code || !/^cta_|^demo/i.test(req.code)) {
      throw apiErrors.invalidArgument(
        "Auth code is invalid or expired",
        "code",
      );
    }
    const deviceError = validateDeviceId(req.deviceId ?? "");
    if (deviceError) throw apiErrors.invalidArgument(deviceError, "deviceId");
    const user = this.state.users[this.state.emailIndex[DEMO_EMAIL] ?? "alex"];
    if (!user) throw apiErrors.notFound("Account not found");
    const session = this.createSession(
      user,
      "oidc",
      req.deviceId,
      req.deviceName,
      false,
    );
    this.persist();
    return { session };
  },

  async beginOidcLink(req: {
    providerId: string;
  }): Promise<{ startUrl: string }> {
    await this.arrive();
    this.requireUser();
    if (!req.providerId)
      throw apiErrors.invalidArgument("Provider is required", "providerId");
    return {
      startUrl: `https://mock.chat.local/oidc/${encodeURIComponent(req.providerId)}/authorize`,
    };
  },

  async unlinkOidcIdentity(req: {
    providerId: string;
  }): Promise<EmptyResponse> {
    await this.arrive();
    const user = this.requireUser();
    const list = this.state.identities[user.id] ?? [];
    if (!list.some((identity) => identity.provider === req.providerId)) {
      throw apiErrors.notFound("Identity not found");
    }
    this.state.identities[user.id] = list.filter(
      (identity) => identity.provider !== req.providerId,
    );
    this.persist();
    return {};
  },

  async listIdentities(): Promise<{
    identities: {
      provider: string;
      email?: string;
      emailVerified: boolean;
      createdAt: string;
    }[];
  }> {
    await this.arrive();
    const user = this.requireUser();
    return { identities: clone(this.state.identities[user.id] ?? []) };
  },
} satisfies ThisType<MockBackendInternal>;
