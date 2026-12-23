import type { User } from "../../../core/api/types.ts";
import { clone } from "./utils.ts";
import type { MockBackendInternal } from "./backend-internal.ts";

export const previewMethods = {
  /* ---------------- preview helpers (not RPCs) ---------------- */

  setPresence(userId: string, presence: User["presence"]): User | null {
    const user = this.state.users[userId];
    if (!user) return null;
    user.presence = presence;
    this.persist();
    return clone(user);
  },
} satisfies ThisType<MockBackendInternal>;
