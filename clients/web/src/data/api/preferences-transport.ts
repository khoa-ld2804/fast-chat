/* PreferencesTransport backed by the mock ChatApi session methods. */
import type { PreferencesTransport } from "../appearance/preferences-sync.ts";
import type { ChatApi } from "../../core/api/index.ts";

export function createChatPreferencesTransport(
  api: Pick<ChatApi, "session">,
): PreferencesTransport {
  return {
    async pull() {
      const prefs = await api.session.getPreferences();
      return { preferences: prefs.appearance, version: prefs.version };
    },
    async push(preferences, meta) {
      const updated = await api.session.updatePreferences({
        appearance: preferences,
        expectedVersion: meta.expectedVersion,
        clientRequestId: meta.clientRequestId,
      });
      return { version: updated.version, preferences: updated.appearance };
    },
  };
}
