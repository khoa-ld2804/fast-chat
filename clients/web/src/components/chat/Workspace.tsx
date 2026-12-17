import {
  $,
  component$,
  isBrowser,
  useComputed$,
  useOnDocument,
  useSignal,
  useStore,
  useVisibleTask$,
} from "@qwik.dev/core";
import { ChannelPanel, type ChannelNotifyMode } from "./ChannelPanel";
import { ChatHeader } from "./ChatHeader";
import { Composer } from "./Composer";
import { EmptyStateView, type EmptyStateRoom } from "./EmptyStateView";
import { MessageList } from "./MessageList";
import { buildSeed } from "./mockView";
import { ROOM_LOAD_MS, isRoomPrefetched } from "~/lib/room-load";
import { SearchOverlay } from "./SearchOverlay";
import {
  SETTINGS_DEFAULT_SECTION,
  SettingsDialog,
  isSettingsSectionId,
  type SettingsSectionId,
} from "~/preview-settings";
import { Sidebar } from "./Sidebar";
import { ThreadPanel } from "./ThreadPanel";
import { VoiceStage } from "./VoiceStage";
import { WorkspaceRail } from "./WorkspaceRail";
import {
  Toast,
  clockNow,
  type ChatAttachment,
  type ChatMessage,
  type ChatReplyRef,
  type ChatRoom,
  type ChatSearchResultView,
  type ChatThreadSummaryView,
  type ChatUser,
  type ChatVoiceParticipant,
  type SearchScope,
} from "./primitives";

export type WorkspaceTemplate = "chat" | "threads" | "search" | "voice" | "empty" | "settings";

export interface WorkspaceProps {
  /** Gallery previews pass a template; the live `/` route leaves it unset. */
  template?: WorkspaceTemplate;
  initialRoomId?: string | null;
  initialThreadOpen?: boolean;
  initialThreadParentId?: string;
  initialSearchOpen?: boolean;
  initialVoice?: boolean | string;
  initialSettingsOpen?: boolean;
  initialToast?: string;
}

const DEFAULT_SEARCH = "design tokens";

function cloneMessage(m: ChatMessage): ChatMessage {
  return {
    ...m,
    replyTo: m.replyTo ? { ...m.replyTo } : null,
    attachments: m.attachments?.map((a) => ({ ...a })),
    reactions: m.reactions?.map((r) => ({ ...r })),
    thread: m.thread
      ? {
          ...m.thread,
          participantIds: m.thread.participantIds ? [...m.thread.participantIds] : undefined,
        }
      : null,
  };
}

function cloneUser(u: ChatUser): ChatUser {
  return { ...u };
}

export const Workspace = component$<WorkspaceProps>((props) => {
  // Built inside the component so Qwik's chunk cycle never evaluates the mock
  // seed at module-init time before the data chunk has initialized.
  const SEED = buildSeed();
  const live = props.template === undefined;
  const roomList = SEED.rooms;
  const workspaceList = SEED.workspaces;
  const voiceMemberIds = SEED.voiceMembers;
  const meId = SEED.currentUser.id;
  const meFallback = SEED.currentUser;
  const workspaceNameFallback = SEED.workspaceName;

  const designRoom = roomList.find((r) => r.id === "design") ?? roomList[0];
  const firstVoiceRoom = roomList.find((r) => r.kind === "voice");
  const mayaDmRoom = roomList.find((r) => r.kind === "dm" && r.userId === "maya") ?? roomList.find((r) => r.kind === "dm");

  const initialVoiceRoomId =
    typeof props.initialVoice === "string"
      ? props.initialVoice
      : props.initialVoice
        ? (firstVoiceRoom?.id ?? null)
        : null;

  const initialActiveRoomId: string | null =
    props.initialRoomId !== undefined
      ? props.initialRoomId
      : props.template === "empty"
        ? null
        : props.template === "voice"
          ? (initialVoiceRoomId ?? firstVoiceRoom?.id ?? designRoom?.id ?? null)
          : (designRoom?.id ?? null);

  /* ---------------- reactive state ---------------- */

  const activeWorkspaceId = useSignal(workspaceList[0]?.id ?? "chat");
  const activeRoomId = useSignal<string | null>(initialActiveRoomId);
  /** Target of an in-flight preview room load (channel row pending + main aria-busy). */
  const pendingRoomId = useSignal<string | null>(null);
  const roomLoadTimer = useSignal<number | null>(null);
  const navWarm = useSignal(false);
  const connectedVoiceRoomId = useSignal<string | null>(
    initialVoiceRoomId ?? (props.template === "voice" ? initialActiveRoomId : null),
  );
  const wantsThreads = !!props.initialThreadOpen || props.template === "threads";
  const threadOpen = useSignal(wantsThreads);
  const activeThreadParentId = useSignal<string | null>(
    wantsThreads || props.initialThreadParentId
      ? (props.initialThreadParentId ?? SEED.primaryThreadParentId)
      : null,
  );
  const searchOpen = useSignal(!!props.initialSearchOpen || props.template === "search");
  const searchQuery = useSignal(DEFAULT_SEARCH);
  const searchScope = useSignal<SearchScope>("all");
  const settingsOpen = useSignal(!!props.initialSettingsOpen || props.template === "settings");
  const settingsSection = useSignal<SettingsSectionId>(SETTINGS_DEFAULT_SECTION);
  const detailsOpen = useSignal(false);
  const sidebarOpen = useSignal(false);
  const roomOverrides = useStore<Record<string, { topic?: string; notify?: ChannelNotifyMode }>>({});
  const micMuted = useSignal(false);
  const deafened = useSignal(false);
  const replyTarget = useSignal<ChatReplyRef | null>(null);
  const replyTargetId = useSignal<string | null>(null);
  const toastMessage = useSignal<string | null>(props.initialToast ?? null);

  const messagesStore = useStore<Record<string, ChatMessage[]>>(() => {
    const copy: Record<string, ChatMessage[]> = {};
    for (const [rid, list] of Object.entries(SEED.messages)) copy[rid] = list.map(cloneMessage);
    return copy;
  });
  const repliesStore = useStore<Record<string, ChatMessage[]>>(() => {
    const copy: Record<string, ChatMessage[]> = {};
    for (const [pid, list] of Object.entries(SEED.threadReplies)) copy[pid] = list.map(cloneMessage);
    return copy;
  });
  const threadsStore = useStore<ChatThreadSummaryView[]>(() => SEED.threads.map((t) => ({ ...t })));
  const usersStore = useStore<Record<string, ChatUser>>(() => {
    const copy: Record<string, ChatUser> = {};
    for (const [id, u] of Object.entries(SEED.users)) copy[id] = cloneUser(u);
    return copy;
  });

  /* ---------------- derived view data ---------------- */

  const usersView = useComputed$<Record<string, ChatUser>>(() => {
    const out: Record<string, ChatUser> = {};
    for (const id of Object.keys(usersStore)) out[id] = cloneUser(usersStore[id]);
    return out;
  });

  const currentUser = useComputed$<ChatUser>(() =>
    cloneUser(usersStore[meId] ?? meFallback),
  );

  const activeWorkspaceName = useComputed$(() => {
    const ws = workspaceList.find((w) => w.id === activeWorkspaceId.value);
    return ws?.name ?? workspaceNameFallback;
  });

  const activeRoom = useComputed$<ChatRoom | null>(() => {
    const id = activeRoomId.value;
    const room = id ? roomList.find((r) => r.id === id) : undefined;
    if (!room) return null;
    const override = roomOverrides[room.id];
    return {
      ...room,
      topic: override?.topic ?? room.topic,
      muted: override?.notify ? override.notify === "none" : room.muted,
    };
  });

  const activeRoomNotify = useComputed$<ChannelNotifyMode>(() => {
    const id = activeRoomId.value;
    if (!id) return "all";
    const override = roomOverrides[id];
    if (override?.notify) return override.notify;
    const room = roomList.find((r) => r.id === id);
    return room?.muted ? "none" : "all";
  });

  const activeRoomMembers = useComputed$<ChatUser[]>(() => {
    const room = activeRoom.value;
    if (!room) return [];
    const ids =
      room.memberIds && room.memberIds.length > 0
        ? room.memberIds
        : room.userId
          ? [meId, room.userId]
          : Object.keys(usersStore);
    const out: ChatUser[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const user = usersStore[id];
      if (user) out.push(cloneUser(user));
    }
    return out;
  });

  const connectedVoiceRoom = useComputed$<ChatRoom | null>(() => {
    const id = connectedVoiceRoomId.value;
    return id ? (roomList.find((r) => r.kind === "voice" && r.id === id) ?? null) : null;
  });

  const voiceParticipants = useComputed$<Record<string, ChatVoiceParticipant[]>>(() => {
    const out: Record<string, ChatVoiceParticipant[]> = {};
    for (const [rid, ids] of Object.entries(voiceMemberIds)) {
      const list: ChatVoiceParticipant[] = [];
      for (const uid of ids) {
        const user = usersStore[uid];
        if (!user) continue;
        list.push({
          user: cloneUser(user),
          muted: uid === meId ? micMuted.value : false,
        });
      }
      out[rid] = list;
    }
    return out;
  });

  const activeMessages = useComputed$<ChatMessage[]>(() => {
    const id = activeRoomId.value;
    return id ? (messagesStore[id] ?? []).map(cloneMessage) : [];
  });

  const voiceMessages = useComputed$<ChatMessage[]>(() => {
    const id = connectedVoiceRoomId.value;
    return id ? (messagesStore[id] ?? []).map(cloneMessage) : [];
  });

  const threadsView = useComputed$<ChatThreadSummaryView[]>(() => threadsStore.map((t) => ({ ...t })));

  const activeParentMessage = useComputed$<ChatMessage | null>(() => {
    const pid = activeThreadParentId.value;
    if (!pid) return null;
    for (const id of Object.keys(messagesStore)) {
      const found = messagesStore[id].find((m) => m.id === pid);
      if (found) return cloneMessage(found);
    }
    return null;
  });

  const activeReplies = useComputed$<ChatMessage[]>(() => {
    const pid = activeThreadParentId.value;
    return pid ? (repliesStore[pid] ?? []).map(cloneMessage) : [];
  });

  const inVoice = useComputed$(
    () => connectedVoiceRoomId.value !== null && activeRoomId.value === connectedVoiceRoomId.value,
  );

  const recentRooms: EmptyStateRoom[] = roomList
    .filter((r) => ["design", "engineering", "general", "dm-maya"].includes(r.id))
    .slice(0, 4)
    .map((r) => ({ id: r.id, name: r.name, kind: r.kind, unread: r.unread }));
  if (recentRooms.length === 0) {
    roomList.slice(0, 4).forEach((r) => recentRooms.push({ id: r.id, name: r.name, kind: r.kind, unread: r.unread }));
  }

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

  /* ---------------- global keyboard shortcuts (live only) ---------------- */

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

  // Clear any in-flight preview room-load timer when the workspace unmounts.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    cleanup(() => {
      if (roomLoadTimer.value !== null) {
        window.clearTimeout(roomLoadTimer.value);
        roomLoadTimer.value = null;
      }
    });
  });

  // Warm the workspace's reactive render chunk during idle so the very first
  // channel click paints its pending row immediately instead of paying Qwik's
  // first-resume fetch. The attribute is inert (no layout/visual change).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const warm = () => {
      navWarm.value = true;
    };
    let idleId: number | null = null;
    let timeoutId: number | null = null;
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(warm, { timeout: 300 });
    } else {
      timeoutId = window.setTimeout(warm, 80);
    }
    cleanup(() => {
      if (idleId !== null && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    });
  });

  /* ---------------- actions ---------------- */

  const clearReply = $(() => {
    replyTarget.value = null;
    replyTargetId.value = null;
  });

  const sendMessage = $((roomId: string, text: string, attachment?: ChatAttachment) => {
    const me = usersStore[meId] ?? meFallback;
    const replyId = replyTargetId.value;
    const ref = replyTarget.value;
    const message: ChatMessage = {
      id: `m-local-${Date.now().toString(36)}`,
      authorId: me.id,
      time: clockNow(),
      day: "Today",
      text,
      replyTo: replyId && ref ? { author: ref.author, text: ref.text } : null,
      attachments: attachment ? [attachment] : undefined,
    };
    messagesStore[roomId] = [...(messagesStore[roomId] ?? []), message];
    replyTarget.value = null;
    replyTargetId.value = null;
  });

  const toggleReaction = $((messageId: string, emoji: string) => {
    const toggle = (msg: ChatMessage) => {
      const reactions = (msg.reactions ?? []).map((r) => ({ ...r }));
      const existing = reactions.find((r) => r.emoji === emoji);
      if (!existing) {
        reactions.push({ emoji, count: 1, mine: true });
      } else if (existing.mine) {
        existing.count -= 1;
        existing.mine = false;
        if (existing.count <= 0) reactions.splice(reactions.indexOf(existing), 1);
      } else {
        existing.count += 1;
        existing.mine = true;
      }
      msg.reactions = reactions;
    };
    for (const rid of Object.keys(messagesStore)) {
      const index = messagesStore[rid].findIndex((m) => m.id === messageId);
      if (index >= 0) {
        toggle(messagesStore[rid][index]);
        return;
      }
    }
    for (const pid of Object.keys(repliesStore)) {
      const index = repliesStore[pid].findIndex((m) => m.id === messageId);
      if (index >= 0) {
        toggle(repliesStore[pid][index]);
        return;
      }
    }
  });

  const openThread = $((messageId: string) => {
    activeThreadParentId.value = messageId;
    threadOpen.value = true;
    detailsOpen.value = false;
    const idx = threadsStore.findIndex((t) => t.parentId === messageId);
    if (idx >= 0 && threadsStore[idx].unread) threadsStore[idx].unread = false;
  });

  const showThreadList = $(() => {
    activeThreadParentId.value = null;
    threadOpen.value = true;
    detailsOpen.value = false;
  });

  const closeThreads = $(() => {
    threadOpen.value = false;
  });

  const toggleThreads = $(() => {
    if (threadOpen.value) {
      threadOpen.value = false;
    } else {
      activeThreadParentId.value = null;
      threadOpen.value = true;
      detailsOpen.value = false;
    }
  });

  const toggleDetails = $(() => {
    detailsOpen.value = !detailsOpen.value;
    if (detailsOpen.value) threadOpen.value = false;
  });

  const saveRoomTopic = $((topic: string) => {
    const id = activeRoomId.value;
    if (!id) return;
    roomOverrides[id] = { ...roomOverrides[id], topic };
    toastMessage.value = topic ? "Channel topic updated" : "Channel topic cleared";
  });

  const setRoomNotify = $((mode: ChannelNotifyMode) => {
    const id = activeRoomId.value;
    if (!id) return;
    roomOverrides[id] = { ...roomOverrides[id], notify: mode };
    const room = roomList.find((r) => r.id === id);
    if (mode === "none") {
      toastMessage.value = room?.kind === "dm" ? "Conversation muted" : "Channel muted";
    } else if (mode === "mentions") {
      toastMessage.value = "Only mentions will notify";
    } else {
      toastMessage.value = "All messages will notify";
    }
  });

  const copyChannelLink = $(() => {
    const room = activeRoom.value;
    if (!room) return;
    const link = `${window.location.origin}${window.location.pathname}#${room.id}`;
    if (navigator.clipboard) void navigator.clipboard.writeText(link).catch(() => undefined);
    toastMessage.value = "Link copied to clipboard";
  });

  const leaveChannel = $(() => {
    const room = activeRoom.value;
    if (!room) return;
    detailsOpen.value = false;
    toastMessage.value =
      room.kind === "dm"
        ? "Conversation closed — preview only"
        : `Left #${room.name} — preview only`;
  });

  const selectThread = $((parentId: string) => {
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    pendingRoomId.value = null;
    const thread = threadsStore.find((t) => t.parentId === parentId);
    if (thread) {
      activeRoomId.value = thread.roomId;
      replyTarget.value = null;
      replyTargetId.value = null;
    }
    activeThreadParentId.value = parentId;
    threadOpen.value = true;
    if (thread?.unread) thread.unread = false;
  });

  const sendReply = $((parentId: string, text: string) => {
    const me = usersStore[meId] ?? meFallback;
    const existingReplies = repliesStore[parentId] ?? [];
    const reply: ChatMessage = {
      id: `m-thread-local-${Date.now().toString(36)}`,
      authorId: me.id,
      time: clockNow(),
      day: "Today",
      text,
    };
    repliesStore[parentId] = [...existingReplies, reply];

    let parent: ChatMessage | undefined;
    let parentRoomId = activeRoomId.value ?? designRoom?.id ?? "design";
    for (const rid of Object.keys(messagesStore)) {
      const found = messagesStore[rid].find((m) => m.id === parentId);
      if (found) {
        parent = found;
        parentRoomId = rid;
        break;
      }
    }
    if (parent) {
      parent.thread = {
        count: existingReplies.length + 1,
        lastAt: reply.time,
        unread: false,
        participantIds: [parent.authorId, me.id],
      };
    } else {
      const list = messagesStore[parentRoomId] ?? [];
      const summary = threadsStore.find((t) => t.parentId === parentId);
      messagesStore[parentRoomId] = [
        ...list,
        {
          id: parentId,
          authorId: summary?.authorId ?? me.id,
          time: summary?.lastAt ?? reply.time,
          day: "Today",
          text: summary?.title ?? "Thread started from the gallery",
          thread: { count: existingReplies.length + 1, lastAt: reply.time, unread: false },
        },
      ];
    }

    const idx = threadsStore.findIndex((t) => t.parentId === parentId);
    const room = roomList.find((r) => r.id === parentRoomId);
    if (idx >= 0) {
      threadsStore[idx].count = existingReplies.length + 1;
      threadsStore[idx].lastAt = reply.time;
      threadsStore[idx].lastReplyAuthorId = me.id;
      threadsStore[idx].snippet = text;
      threadsStore[idx].unread = false;
    } else {
      threadsStore.push({
        id: `thread-local-${Date.now().toString(36)}`,
        parentId,
        roomId: parentRoomId,
        roomName: room?.name ?? parentRoomId,
        title: "New thread",
        authorId: parent?.authorId ?? me.id,
        lastReplyAuthorId: me.id,
        count: 1,
        lastAt: reply.time,
        unread: false,
        snippet: text,
      });
    }
  });

  const setReply = $((messageId: string) => {
    const roomId = activeRoomId.value;
    if (!roomId) return;
    const msg = messagesStore[roomId]?.find((m) => m.id === messageId);
    if (!msg) return;
    replyTargetId.value = messageId;
    replyTarget.value = {
      author: usersStore[msg.authorId]?.name ?? "Unknown member",
      text: msg.text,
    };
  });

  const commitRoom = $((roomId: string) => {
    const room = roomList.find((r) => r.id === roomId);
    if (!room) return;
    activeRoomId.value = room.id;
    activeThreadParentId.value = null;
    replyTarget.value = null;
    replyTargetId.value = null;
    if (room.kind === "voice") connectedVoiceRoomId.value = room.id;
    if (sidebarOpen.value) sidebarOpen.value = false;
  });

  const cancelRoomLoad = $(() => {
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    pendingRoomId.value = null;
  });

  const selectRoom = $((roomId: string) => {
    const room = roomList.find((r) => r.id === roomId);
    if (!room) return;
    const targetId = room.id;
    // Clicking the room already open never shows a loader.
    if (targetId === activeRoomId.value) {
      if (roomLoadTimer.value !== null) {
        window.clearTimeout(roomLoadTimer.value);
        roomLoadTimer.value = null;
      }
      pendingRoomId.value = null;
      commitRoom(targetId);
      return;
    }
    // Rapid clicks cancel the previous timer; only the latest target commits.
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    pendingRoomId.value = targetId;
    // Preview simulates the fetch (~200ms). Future hover/focus prefetch can
    // call `markRoomPrefetched(id)` so ready rooms switch instantly.
    if (isRoomPrefetched(targetId)) {
      pendingRoomId.value = null;
      commitRoom(targetId);
      return;
    }
    roomLoadTimer.value = window.setTimeout(() => {
      roomLoadTimer.value = null;
      pendingRoomId.value = null;
      commitRoom(targetId);
    }, ROOM_LOAD_MS);
  });

  const leaveVoice = $(() => {
    cancelRoomLoad();
    const leftId = connectedVoiceRoomId.value;
    connectedVoiceRoomId.value = null;
    if (leftId && activeRoomId.value === leftId) activeRoomId.value = designRoom?.id ?? null;
    toastMessage.value = "Left the voice room";
  });

  const toggleMic = $(() => {
    micMuted.value = !micMuted.value;
    toastMessage.value = micMuted.value ? "Microphone muted" : "Microphone on";
  });

  const toggleDeafen = $(() => {
    deafened.value = !deafened.value;
    toastMessage.value = deafened.value ? "Audio deafened" : "Audio restored";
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

  const selectSearchResult = $((result: ChatSearchResultView) => {
    const target = roomList.find((r) => r.id === result.roomId);
    const author = usersStore[result.authorId]?.name ?? "Unknown member";
    const toast = `Jumped to ${result.roomLabel} · ${author}`;
    searchOpen.value = false;
    threadOpen.value = false;
    if (!target) return;
    const targetId = target.id;
    const finishJump = () => {
      activeRoomId.value = targetId;
      activeThreadParentId.value = null;
      replyTarget.value = null;
      replyTargetId.value = null;
      if (target.kind === "voice") connectedVoiceRoomId.value = targetId;
      if (sidebarOpen.value) sidebarOpen.value = false;
      toastMessage.value = toast;
    };
    if (roomLoadTimer.value !== null) {
      window.clearTimeout(roomLoadTimer.value);
      roomLoadTimer.value = null;
    }
    if (targetId === activeRoomId.value) {
      pendingRoomId.value = null;
      finishJump();
      return;
    }
    pendingRoomId.value = targetId;
    if (isRoomPrefetched(targetId)) {
      pendingRoomId.value = null;
      finishJump();
      return;
    }
    roomLoadTimer.value = window.setTimeout(() => {
      roomLoadTimer.value = null;
      pendingRoomId.value = null;
      finishJump();
    }, ROOM_LOAD_MS);
  });

  const selectWorkspace = $((id: string) => {
    activeWorkspaceId.value = id;
    const ws = workspaceList.find((w) => w.id === id);
    if (ws) toastMessage.value = `Switched to ${ws.name}`;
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

  /* ---------------- render ---------------- */

  const room = activeRoom.value;
  const pendingRoom = pendingRoomId.value
    ? (roomList.find((r) => r.id === pendingRoomId.value) ?? null)
    : null;
  const pendingRoomLabel = pendingRoom
    ? pendingRoom.kind === "dm"
      ? `@${pendingRoom.name}`
      : `#${pendingRoom.name}`
    : "";
  const voiceRoom = connectedVoiceRoom.value;
  const showVoice = inVoice.value && voiceRoom !== null;
  const threadPanelOpen = threadOpen.value && room !== null && !showVoice;
  const detailsPanelOpen = detailsOpen.value && room !== null && !showVoice && !threadPanelOpen;

  return (
    <div class="relative flex h-full min-h-0 w-full overflow-hidden bg-[var(--surface-0)] font-sans text-[13.5px] text-[var(--text-primary)] antialiased">
      {navWarm.value ? <span hidden data-nav-ready="true" /> : null}
      {/* Persistent chrome: desktop / tablet. Below md the sidebar becomes an off-canvas drawer. */}
      <div class="hidden h-full shrink-0 md:flex">
        <WorkspaceRail
          workspaces={workspaceList}
          activeWorkspaceId={activeWorkspaceId.value}
          onSelectWorkspace$={selectWorkspace}
          onAddWorkspace$={() => (toastMessage.value = "Workspace creation isn't part of this preview")}
          onOpenSettings$={openSettings}
        />

        <Sidebar
          workspaceName={activeWorkspaceName.value}
          categories={SEED.categories}
          users={usersView.value}
          currentUser={currentUser.value}
          activeRoomId={activeRoomId.value}
          pendingRoomId={pendingRoomId.value}
          connectedVoiceRoomId={connectedVoiceRoomId.value}
          voiceParticipants={voiceParticipants.value}
          threadCount={threadsView.value.length}
          mentionCount={SEED.mentionCount}
          threadActive={threadOpen.value && !showVoice}
          micMuted={micMuted.value}
          deafened={deafened.value}
          onSelectRoom$={selectRoom}
          onOpenSearch$={openSearch}
          onOpenThreads$={showThreadList}
          onOpenMentions$={openMentions}
          onToggleMic$={toggleMic}
          onToggleDeafen$={toggleDeafen}
          onOpenSettings$={openSettings}
          onSignOut$={signOut}
          onToast$={toastFromSettings}
        />
      </div>

      <main
        class="relative flex min-h-0 min-w-0 flex-1 flex-col"
        aria-busy={pendingRoomId.value ? "true" : undefined}
        data-pending-room={pendingRoomId.value ?? undefined}
        style={{
          backgroundImage:
            "radial-gradient(1100px 520px at 84% -14%, color-mix(in oklab, var(--accent) 20%, transparent), transparent 68%), radial-gradient(760px 460px at 0% 112%, color-mix(in oklab, var(--accent-2) 12%, transparent), transparent 72%)",
        }}
      >
        {pendingRoomId.value ? (
          <div
            role="status"
            aria-live="polite"
            data-room-loading-cue="true"
            class="pointer-events-none absolute left-1/2 top-[calc(var(--header-h)+10px)] z-40 -translate-x-1/2"
          >
            <span class="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border-strong)] bg-[var(--surface-1)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] shadow-[var(--shadow-1)]">
              <span
                aria-hidden="true"
                class="inline-flex h-3 min-w-3 shrink-0 items-center justify-center text-[var(--accent-text)]"
              >
                <span class="room-pending-spinner block size-2.5 rounded-full border-[1.5px] border-current border-t-transparent" />
                <span class="room-pending-dots hidden leading-none">…</span>
              </span>
              <span>Loading {pendingRoomLabel}</span>
            </span>
          </div>
        ) : null}
        {showVoice && voiceRoom ? (
          <VoiceStage
            roomName={voiceRoom.name}
            participants={voiceParticipants.value[voiceRoom.id] ?? []}
            currentUserId={currentUser.value.id}
            messages={voiceMessages.value}
            users={usersView.value}
            micMuted={micMuted.value}
            deafened={deafened.value}
            onToggleMic$={toggleMic}
            onToggleDeafen$={toggleDeafen}
            onLeave$={leaveVoice}
            onInvite$={() => (toastMessage.value = "Invites aren't part of this preview")}
            onSendChat$={(text, attachment) => {
              const rid = connectedVoiceRoomId.value;
              if (rid) sendMessage(rid, text, attachment);
            }}
          />
        ) : room ? (
          <div class="flex min-h-0 min-w-0 flex-1">
            <div class="flex min-h-0 min-w-0 flex-1 flex-col">
              <ChatHeader
                name={room.name}
                kind={room.kind}
                topic={room.topic}
                memberCount={room.memberCount}
                pinnedCount={room.kind === "dm" ? 0 : SEED.pinnedCount}
                threadOpen={threadOpen.value}
                detailsOpen={detailsPanelOpen}
                dmPresence={
                  room.kind === "dm" && room.userId ? usersView.value[room.userId]?.presence : undefined
                }
                onToggleThreads$={toggleThreads}
                onToggleDetails$={toggleDetails}
                onOpenSearch$={openSearch}
                onOpenSidebar$={openSidebar}
              />

              <MessageList
                messages={activeMessages.value}
                users={usersView.value}
                currentUserId={currentUser.value.id}
                roomName={room.name}
                roomKind={room.kind}
                topic={room.topic}
                anchor={live ? "bottom" : "top"}
                onOpenThread$={openThread}
                onReply$={setReply}
                onReact$={toggleReaction}
              />

              <Composer
                roomName={room.name}
                roomKind={room.kind}
                replyTo={replyTarget.value}
                onCancelReply$={clearReply}
                onSend$={(text, attachment) => {
                  const rid = activeRoomId.value;
                  if (rid) sendMessage(rid, text, attachment);
                }}
              />
            </div>

            {threadPanelOpen && (
              <ThreadPanel
                parent={activeParentMessage.value}
                replies={activeReplies.value}
                threads={threadsView.value}
                activeParentId={activeThreadParentId.value}
                roomLabel={room.kind === "dm" ? `@${room.name}` : `#${room.name}`}
                highlightComposer={props.template === "threads"}
                users={usersView.value}
                onClose$={closeThreads}
                onShowList$={showThreadList}
                onSelectThread$={selectThread}
                onSendReply$={(text) => {
                  const pid = activeThreadParentId.value;
                  if (pid) sendReply(pid, text);
                }}
              />
            )}

            {detailsPanelOpen && (
              <ChannelPanel
                room={room}
                members={activeRoomMembers.value}
                currentUserId={currentUser.value.id}
                pinnedCount={room.kind === "dm" ? 0 : SEED.pinnedCount}
                notify={activeRoomNotify.value}
                onClose$={toggleDetails}
                onSaveTopic$={saveRoomTopic}
                onSetNotify$={setRoomNotify}
                onOpenSearch$={openSearch}
                onCopyLink$={copyChannelLink}
                onLeave$={leaveChannel}
              />
            )}
          </div>
        ) : (
          <EmptyStateView
            primaryRoom={
              designRoom
                ? { id: designRoom.id, name: designRoom.name, kind: designRoom.kind, unread: designRoom.unread }
                : undefined
            }
            dmRoom={
              mayaDmRoom
                ? { id: mayaDmRoom.id, name: mayaDmRoom.name, kind: mayaDmRoom.kind, unread: mayaDmRoom.unread }
                : undefined
            }
            recentRooms={recentRooms}
            onOpenRoom$={selectRoom}
            onOpenSearch$={openSearch}
          />
        )}
      </main>

      {/* Mobile sidebar drawer (below md only) */}
      {sidebarOpen.value && (
        <div class="fixed inset-0 z-50 md:hidden">
          <button
            type="button"
            aria-label="Close navigation"
            onClick$={closeSidebar}
            class="ui-overlay absolute inset-0 block h-full w-full bg-[var(--overlay)] focus-visible:outline-none"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            class="ui-drawer absolute inset-y-0 left-0 flex w-[min(84vw,300px)] max-w-full pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-2)]"
          >
            <Sidebar
              drawer
              workspaceName={activeWorkspaceName.value}
              categories={SEED.categories}
              users={usersView.value}
              currentUser={currentUser.value}
              activeRoomId={activeRoomId.value}
              pendingRoomId={pendingRoomId.value}
              connectedVoiceRoomId={connectedVoiceRoomId.value}
              voiceParticipants={voiceParticipants.value}
              threadCount={threadsView.value.length}
              mentionCount={SEED.mentionCount}
              threadActive={threadOpen.value && !showVoice}
              micMuted={micMuted.value}
              deafened={deafened.value}
              onSelectRoom$={selectFromSidebar}
              onOpenSearch$={searchFromSidebar}
              onOpenThreads$={threadsFromSidebar}
              onOpenMentions$={mentionsFromSidebar}
              onToggleMic$={toggleMic}
              onToggleDeafen$={toggleDeafen}
              onOpenSettings$={settingsFromSidebar}
              onSignOut$={signOut}
              onToast$={toastFromSettings}
              onClose$={closeSidebar}
            />
          </div>
        </div>
      )}

      {searchOpen.value && (
        <SearchOverlay
          query={searchQuery.value}
          scope={searchScope.value}
          results={SEED.searchResults}
          users={usersView.value}
          autoFocus={live}
          onQueryChange$={(q) => (searchQuery.value = q)}
          onScopeChange$={(scope) => (searchScope.value = scope)}
          onSelectResult$={selectSearchResult}
          onClose$={() => (searchOpen.value = false)}
        />
      )}

      {settingsOpen.value && (
        <SettingsDialog
          currentUser={currentUser.value}
          initialSection={settingsSection.value}
          onSectionChange$={syncSettingsSection}
          onSave$={saveSettings}
          onClose$={closeSettings}
          onSignOut$={signOut}
          onToast$={toastFromSettings}
        />
      )}

      {toastMessage.value && (
        <Toast
          message={toastMessage.value}
          contained
          onDismiss$={$(() => {
            toastMessage.value = null;
          })}
        />
      )}
    </div>
  );
});
