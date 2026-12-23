import { normalizeEmail } from "../../../core/api/index.ts";
import { createSeedState } from "./seed-state.ts";
import type { MockState } from "./types.ts";
import { clone } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const helperMethods = {
  /* ---- public persistence/auth helpers (not proto RPCs) ---- */

  get latency(): number {
    return this.latencyMs;
  },

  setLatency(ms: number): void {
    this.latencyMs = Math.max(0, ms);
  },

  /** Select which opaque session token subsequent calls authenticate with. */
  setActiveToken(token: string | null): void {
    this.state.activeToken = token;
    this.persist();
  },

  getActiveToken(): string | null {
    return this.state.activeToken;
  },

  /** Read-only snapshot (tests/debug). */
  snapshot(): MockState {
    return clone(this.state);
  },

  reset(): void {
    this.state = createSeedState(this.nowFn());
    this.persist();
  },

  peekVerificationToken(email: string): string | null {
    const normalized = normalizeEmail(email);
    for (const [token, entry] of Object.entries(this.state.verifications)) {
      if (entry.email === normalized) return token;
    }
    return null;
  },

  peekPasswordResetToken(email: string): string | null {
    const normalized = normalizeEmail(email);
    const userId = this.state.emailIndex[normalized];
    if (!userId) return null;
    for (const [token, entry] of Object.entries(this.state.passwordResets)) {
      if (entry.userId === userId) return token;
    }
    return null;
  },
} satisfies ThisType<MockBackendInternal>;
