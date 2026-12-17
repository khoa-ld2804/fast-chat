import { $, isBrowser, useOnDocument, useVisibleTask$, type QRL } from "@qwik.dev/core";
import {
  SETTINGS_DEFAULT_SECTION,
  isSettingsSectionId,
  type SettingsSectionId,
} from "~/preview-settings";
import { DEFAULT_SEARCH } from "./types";
import type { WorkspaceModel } from "./useWorkspaceModel";
import type { ConversationActions } from "./useConversationActions";
import type { RoomActions } from "./useRoomActions";

/**
 * Settings/search/voice-toggle chrome actions plus keyboard shortcuts,
 * settings deep-linking and the mobile sidebar drawer bindings.
 */
export function useChromeActions(model: WorkspaceModel, conversation: ConversationActions, room: RoomActions) {
  const { selectRoom } = room;
  const { showThreadList } = conversation;
  const {
    live,
    settingsOpen,
    settingsSection,
    searchOpen,
    searchQuery,
    searchScope,
    sidebarOpen,
    detailsOpen,
    threadOpen,
    replyTarget,
    replyTargetId,
    toastMessage,
    usersStore,
    meId,
  } = model;

  /* ---------------- settings ---------------- */

  const syncSettingsUrl = $((section: SettingsSectionId | null) => {
    if (!isBrowser || !live) return;
    try {
      const url = new URL(window.location.href);
      if (section) {
        url.searchParams.set("settings", section);
      } else if (url.searchParams.has("settings")) {
        url.searchParams.delete("settings");
      } else {
        return;
      }
      window.history.replaceState(null, "", url.toString());
    } catch {
      /* History can be unavailable in sandboxed frames. */
    }
  });

  const closeSettings = $(() => {
    settingsOpen.value = false;
    syncSettingsUrl(null);
  });

  const openSettings = $((section?: SettingsSectionId) => {
    const next = isSettingsSectionId(section) ? section : SETTINGS_DEFAULT_SECTION;
    settingsSection.value = next;
    settingsOpen.value = true;
    searchOpen.value = false;
    syncSettingsUrl(next);
  });

  const syncSettingsSection = $((section: SettingsSectionId) => {
    settingsSection.value = section;
    syncSettingsUrl(section);
  });

  const saveSettings = $((name: string) => {
    const me = usersStore[meId];
    if (me) me.name = name;
    toastMessage.value = "Profile saved";
  });

  const signOut = $(() => {
    closeSettings();
    toastMessage.value = "Signed out — demo only";
  });

  /* ---------------- search ---------------- */

  const openSearch = $(() => {
    searchQuery.value = DEFAULT_SEARCH;
    searchScope.value = "all";
    searchOpen.value = true;
  });

  const openMentions = $(() => {
    searchQuery.value = "";
    searchScope.value = "messages";
    searchOpen.value = true;
  });

  /* ---------------- keyboard shortcuts (live only) ---------------- */

  useOnDocument(
    "keydown",
    $((e) => {
      if (!live) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (settingsOpen.value) return;
        if (searchOpen.value) {
          searchOpen.value = false;
        } else {
          searchQuery.value = DEFAULT_SEARCH;
          searchScope.value = "all";
          searchOpen.value = true;
        }
        return;
      }
      if (e.key === "Escape") {
        if (sidebarOpen.value) {
          sidebarOpen.value = false;
        } else if (settingsOpen.value) {
          // SettingsDialog owns Escape so it can play its fade-out before unmounting.
        } else if (searchOpen.value) {
          searchOpen.value = false;
        } else if (detailsOpen.value) {
          detailsOpen.value = false;
        } else if (threadOpen.value) {
          threadOpen.value = false;
        } else if (replyTarget.value) {
          replyTarget.value = null;
          replyTargetId.value = null;
        }
      }
    }),
  );

  /* ---------------- deep link (?settings=<section>) ---------------- */

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser || !live) return;
    const readSection = (): SettingsSectionId | null => {
      try {
        const id = new URLSearchParams(window.location.search).get("settings");
        return isSettingsSectionId(id) ? id : null;
      } catch {
        return null;
      }
    };
    const initial = readSection();
    if (initial) {
      settingsSection.value = initial;
      settingsOpen.value = true;
      searchOpen.value = false;
    }
    const onPopState = () => {
      const id = readSection();
      if (id) {
        settingsSection.value = id;
        settingsOpen.value = true;
      }
    };
    window.addEventListener("popstate", onPopState);
    cleanup(() => window.removeEventListener("popstate", onPopState));
  });

  /* ---------------- mobile sidebar drawer ---------------- */

  const openSidebar = $(() => {
    sidebarOpen.value = true;
  });

  const closeSidebar = $(() => {
    sidebarOpen.value = false;
  });

  const selectFromSidebar = $((roomId: string) => {
    // Keep the drawer open through the brief pending state so the tapped row's
    // spinner is visible; commitRoom closes the drawer when the room opens.
    selectRoom(roomId);
  });

  const threadsFromSidebar = $(() => {
    sidebarOpen.value = false;
    showThreadList();
  });

  const mentionsFromSidebar = $(() => {
    sidebarOpen.value = false;
    openMentions();
  });

  const settingsFromSidebar = $((section?: SettingsSectionId) => {
    sidebarOpen.value = false;
    openSettings(section);
  });

  const toastFromSettings = $((message: string) => {
    toastMessage.value = message;
  });

  const searchFromSidebar = $(() => {
    sidebarOpen.value = false;
    openSearch();
  });

  return {
    openSettings,
    syncSettingsSection,
    saveSettings,
    signOut,
    closeSettings,
    openSearch,
    openMentions,
    openSidebar,
    closeSidebar,
    selectFromSidebar,
    threadsFromSidebar,
    mentionsFromSidebar,
    settingsFromSidebar,
    toastFromSettings,
    searchFromSidebar,
  };
}

export type ChromeActions = ReturnType<typeof useChromeActions>;
export type { QRL };
