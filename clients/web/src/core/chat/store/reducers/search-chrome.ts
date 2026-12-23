/* Reducer slice for search panel state, settings, desktop chrome shortcuts,
 * sidebar drawer, toasts, and nav warmup. */
import type { ChatContext } from "../../context";
import type { ChatEvent } from "../../events";
import {
  applyKeyDown,
  applySelectRoom,
  openSettingsState,
} from "../helpers/navigation";
import { DEFAULT_SEARCH } from "../../types";

export function reduceSearchChromeEvents(
  ctx: ChatContext,
  event: ChatEvent,
): ChatContext {
  switch (event.type) {
    case "search/open":
      return {
        ...ctx,
        searchQuery: DEFAULT_SEARCH,
        searchScope: "all",
        searchOpen: true,
      };

    case "search/openMentions":
      return {
        ...ctx,
        searchQuery: "",
        searchScope: "messages",
        searchOpen: true,
      };

    case "search/setQuery":
      return { ...ctx, searchQuery: event.query };

    case "search/setScope":
      return { ...ctx, searchScope: event.scope };

    case "search/close":
      return { ...ctx, searchOpen: false };

    /* ---------------- settings + chrome ---------------- */
    case "settings/open":
      return openSettingsState(ctx, event.section);

    case "settings/close":
      return { ...ctx, settingsOpen: false };

    case "settings/syncSection":
      return { ...ctx, settingsSection: event.section };

    case "settings/save": {
      const meId = ctx.seed.currentUser.id;
      const me = ctx.users[meId];
      return {
        ...ctx,
        users: me
          ? { ...ctx.users, [meId]: { ...me, name: event.name } }
          : ctx.users,
        toastMessage: "Profile saved",
      };
    }

    case "settings/fromUrl": {
      if (!ctx.live || !event.section) return ctx;
      return {
        ...ctx,
        settingsSection: event.section,
        settingsOpen: true,
        searchOpen: event.initial ? false : ctx.searchOpen,
      };
    }

    case "chrome/signOut":
      return {
        ...ctx,
        settingsOpen: false,
        toastMessage: "Signed out — demo only",
      };

    case "chrome/keyDown":
      return applyKeyDown(ctx, event);

    /* ---------------- mobile sidebar drawer ---------------- */
    case "sidebar/open":
      return { ...ctx, sidebarOpen: true };

    case "sidebar/close":
      return { ...ctx, sidebarOpen: false };

    case "sidebar/selectRoom":
      return applySelectRoom(ctx, event.roomId);

    case "sidebar/showThreads":
      return {
        ...ctx,
        sidebarOpen: false,
        activeThreadParentId: null,
        threadOpen: true,
        detailsOpen: false,
      };

    case "sidebar/openMentions":
      return {
        ...ctx,
        sidebarOpen: false,
        searchQuery: "",
        searchScope: "messages",
        searchOpen: true,
      };

    case "sidebar/openSettings":
      return { ...openSettingsState(ctx, event.section), sidebarOpen: false };

    case "sidebar/openSearch":
      return {
        ...ctx,
        sidebarOpen: false,
        searchQuery: DEFAULT_SEARCH,
        searchScope: "all",
        searchOpen: true,
      };

    /* ---------------- toast + lifecycle ---------------- */
    case "toast/set":
      return { ...ctx, toastMessage: event.message };

    case "toast/clear":
    case "toast/dismiss":
      return ctx.toastMessage === null ? ctx : { ...ctx, toastMessage: null };

    case "nav/warm":
      return ctx.navWarm ? ctx : { ...ctx, navWarm: true };
  }
  return ctx;
}
