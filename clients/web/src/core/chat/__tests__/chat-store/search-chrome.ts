/* Search, room overrides, voice controls, and settings/deep-link store tests. */
import assert from "node:assert/strict";
import test from "node:test";
import {
  ROOM_LOAD_MS,
  buildChatSeed,
  createChatStore,
  harness,
  makeFakeClipboard,
  makeFakeClock,
  makeFakeScheduler,
  makeFakeUrl,
  markRoomPrefetched,
  resetRoomPrefetchCache,
} from "./harness.ts";

test("search state, result jump pending/prefetch/current/missing", () => {
  resetRoomPrefetchCache();
  const { store, sched } = harness();
  const seed = buildChatSeed();
  const resultEng = seed.searchResults.find((r) => r.id === "search-03")!;
  const resultDesign = seed.searchResults.find((r) => r.id === "search-01")!;
  const resultVoice = {
    ...resultEng,
    id: "search-v",
    roomId: "daily-standup",
    roomLabel: "#daily-standup",
    authorId: "jonas",
  };

  // Search open/set/mentions/close.
  store.actions.setSearchQuery("palette");
  store.actions.setSearchScope("files");
  assert.equal(store.getView().searchQuery, "palette");
  assert.equal(store.getView().searchScope, "files");
  store.actions.openSearch();
  assert.equal(store.getView().searchOpen, true);
  assert.equal(store.getView().searchQuery, "design tokens");
  assert.equal(store.getView().searchScope, "all");
  store.actions.closeSearch();
  assert.equal(store.getView().searchOpen, false);
  store.actions.openMentions();
  assert.equal(store.getView().searchOpen, true);
  assert.equal(store.getView().searchQuery, "");
  assert.equal(store.getView().searchScope, "messages");

  // Pending jump: search/thread close immediately, room commits on timer with toast.
  store.actions.openSearch();
  store.actions.openThread("m-design-07");
  store.actions.selectSearchResult(resultEng);
  let view = store.getView();
  assert.equal(view.searchOpen, false);
  assert.equal(view.threadOpen, false);
  assert.equal(view.pendingRoomId, "engineering");
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.toastMessage, null);
  assert.deepEqual(sched.pending(), [ROOM_LOAD_MS]);
  sched.tick();
  view = store.getView();
  assert.equal(view.activeRoomId, "engineering");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.activeThreadParentId, null);
  assert.equal(view.replyTarget, null);
  assert.equal(view.toastMessage, "Jumped to #engineering · Jonas Berg");

  // Same active room jumps immediately with no loader.
  store.actions.openSearch();
  store.actions.selectSearchResult(resultEng);
  view = store.getView();
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.activeRoomId, "engineering");
  assert.equal(view.threadOpen, false);
  assert.equal(view.toastMessage, "Jumped to #engineering · Jonas Berg");
  assert.equal(sched.pending().length, 0);

  // Prefetched jumps immediately and closes sidebar.
  markRoomPrefetched("design");
  store.actions.openSidebar();
  store.actions.openSearch();
  store.actions.selectSearchResult(resultDesign);
  view = store.getView();
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.threadOpen, false);
  assert.equal(view.toastMessage, "Jumped to #design · Maya Chen");
  assert.equal(sched.pending().length, 0);

  // Voice target connects voice on commit.
  store.actions.selectSearchResult(resultVoice);
  sched.tick();
  view = store.getView();
  assert.equal(view.activeRoomId, "daily-standup");
  assert.equal(view.connectedVoiceRoomId, "daily-standup");
  assert.equal(view.inVoice, true);

  // Missing target closes overlays, leaves toast and timer alone.
  store.actions.openSearch();
  store.actions.openThread("m-design-07");
  store.dispatch({
    type: "room/searchResult",
    result: {
      id: "x",
      roomId: "missing",
      roomLabel: "#missing",
      authorId: "alex",
      text: "",
      time: "",
    },
  });
  view = store.getView();
  assert.equal(view.searchOpen, false);
  assert.equal(view.threadOpen, false);
  assert.equal(view.activeRoomId, "daily-standup");
  assert.equal(view.toastMessage, "Jumped to #daily-standup · Jonas Berg");
  resetRoomPrefetchCache();
});

test("topic/notify overrides, copy link, leave channel", () => {
  const { store, url, clipboard } = harness();
  assert.equal(
    store.getView().activeRoom?.topic,
    "Design system, critique, and interface craft",
  );
  store.actions.saveRoomTopic("Fresh topic");
  let view = store.getView();
  assert.equal(view.activeRoom?.topic, "Fresh topic");
  assert.equal(view.roomOverrides.design?.topic, "Fresh topic");
  assert.equal(view.toastMessage, "Channel topic updated");
  store.actions.saveRoomTopic("");
  view = store.getView();
  assert.equal(view.activeRoom?.topic, "");
  assert.equal(view.toastMessage, "Channel topic cleared");

  store.actions.setRoomNotify("mentions");
  view = store.getView();
  assert.equal(view.activeRoomNotify, "mentions");
  assert.equal(view.toastMessage, "Notifications set to mentions");
  store.actions.setRoomNotify("none");
  view = store.getView();
  assert.equal(view.activeRoomNotify, "none");
  assert.equal(view.activeRoom?.muted, true);
  store.actions.setRoomNotify("all");
  assert.equal(store.getView().activeRoomNotify, "all");
  assert.equal(store.getView().activeRoom?.muted, false);

  // Muted seed room defaults to none until overridden.
  markRoomPrefetched("backend");
  store.actions.selectRoom("backend");
  resetRoomPrefetchCache();
  assert.equal(store.getView().activeRoomNotify, "none");
  store.actions.setRoomNotify("mentions");
  assert.equal(store.getView().activeRoomNotify, "mentions");

  // copyChannelLink builds origin+pathname#room and writes clipboard.
  markRoomPrefetched("design");
  store.actions.selectRoom("design");
  resetRoomPrefetchCache();
  url.set("https://chat.example/app/room?foo=1");
  store.actions.copyChannelLink();
  assert.deepEqual(clipboard.writes, ["https://chat.example/app/room#design"]);
  assert.equal(store.getView().toastMessage, "Link copied to clipboard");

  // Clipboard/URL failure is swallowed, but toast still reports copied.
  const noUrl = createChatStore({
    seed: buildChatSeed(),
    ports: {
      clipboard: {
        writeText: () => {
          throw new Error("denied");
        },
      },
    },
  });
  noUrl.actions.copyChannelLink();
  assert.equal(noUrl.getView().toastMessage, "Link copied to clipboard");

  // leaveChannel sets non-DM and DM toast, closes details.
  store.actions.toggleDetails();
  assert.equal(store.getView().detailsOpen, true);
  store.actions.leaveChannel();
  assert.equal(store.getView().detailsOpen, false);
  assert.equal(store.getView().toastMessage, "Left #design — preview only");
  markRoomPrefetched("dm-maya");
  store.actions.selectRoom("dm-maya");
  resetRoomPrefetchCache();
  store.actions.leaveChannel();
  assert.equal(
    store.getView().toastMessage,
    "Conversation closed — preview only",
  );

  // No active room: actions are no-ops.
  const empty = harness(buildChatSeed(), { template: "empty" });
  empty.store.actions.saveRoomTopic("x");
  empty.store.actions.setRoomNotify("none");
  empty.store.actions.copyChannelLink();
  empty.store.actions.leaveChannel();
  assert.equal(empty.store.getView().toastMessage, null);
  assert.equal(empty.store.getView().roomOverrides.design, undefined);
  assert.deepEqual(empty.clipboard.writes, []);
});

test("mic, deafen, voice connect/leave, voice selector state", () => {
  const { store, sched } = harness();
  store.actions.toggleMic();
  assert.equal(store.getView().micMuted, true);
  assert.equal(store.getView().toastMessage, "Microphone muted");
  let participants = store.getView().voiceParticipants["design-critique"];
  assert.deepEqual(
    participants.map((p) => p.user.id),
    ["maya", "sofia", "alex"],
  );
  assert.equal(participants.find((p) => p.user.id === "alex")?.muted, true);
  assert.equal(participants.find((p) => p.user.id === "maya")?.muted, false);
  store.actions.toggleMic();
  assert.equal(store.getView().micMuted, false);
  assert.equal(store.getView().toastMessage, "Microphone on");
  participants = store.getView().voiceParticipants["design-critique"];
  assert.equal(participants.find((p) => p.user.id === "alex")?.muted, false);

  store.actions.toggleDeafen();
  assert.equal(store.getView().deafened, true);
  assert.equal(store.getView().toastMessage, "Audio deafened");
  store.actions.toggleDeafen();
  assert.equal(store.getView().deafened, false);
  assert.equal(store.getView().toastMessage, "Audio restored");

  // Connect via room select, then leave -> active room resets to design.
  store.actions.selectRoom("daily-standup");
  sched.tick();
  let view = store.getView();
  assert.equal(view.connectedVoiceRoomId, "daily-standup");
  assert.equal(view.connectedVoiceRoom?.id, "daily-standup");
  assert.equal(view.inVoice, true);
  assert.equal(
    view.voiceMessages.length,
    store.getContext().messagesByRoom["daily-standup"]?.length ?? 0,
  );
  store.actions.leaveVoice();
  view = store.getView();
  assert.equal(view.connectedVoiceRoomId, null);
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.inVoice, false);
  assert.equal(view.toastMessage, "Left the voice room");

  // leaveVoice cancels pending load; if not viewing connected room, active stays.
  store.actions.selectRoom("daily-standup");
  sched.tick();
  markRoomPrefetched("design");
  store.actions.selectRoom("design");
  resetRoomPrefetchCache();
  assert.equal(store.getView().activeRoomId, "design");
  assert.equal(store.getView().connectedVoiceRoomId, "daily-standup");
  store.actions.selectRoom("critique");
  assert.equal(store.getView().pendingRoomId, "critique");
  store.actions.leaveVoice();
  view = store.getView();
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.roomLoadTimer, null);
  assert.equal(sched.pending().length, 0);
  assert.equal(view.activeRoomId, "design");
  assert.equal(view.connectedVoiceRoomId, null);

  // Leave voice with no connection still toasts and cancels pending.
  store.actions.selectRoom("engineering");
  store.actions.leaveVoice();
  view = store.getView();
  assert.equal(view.toastMessage, "Left the voice room");
  assert.equal(view.pendingRoomId, null);
  assert.equal(view.activeRoomId, "design");
});

test("settings URL sync, deep link, profile save, signout/toast", () => {
  const url = makeFakeUrl("https://chat.example/app/?settings=members&foo=1");
  const sched = makeFakeScheduler();
  const clock = makeFakeClock();
  const store = createChatStore({
    seed: buildChatSeed(),
    initialSearchOpen: true,
    ports: {
      scheduler: sched.scheduler,
      clock: clock.clock,
      url: url.port,
      clipboard: makeFakeClipboard().port,
    },
  });
  // Initial deep-link opens settings, sets section, closes search.
  let view = store.getView();
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "members");
  assert.equal(view.searchOpen, false);
  assert.equal(url.replaced.length, 0);

  // openSettings updates URL + closes search.
  store.actions.openSearch();
  store.actions.openSettings("appearance");
  view = store.getView();
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "appearance");
  assert.equal(view.searchOpen, false);
  assert.equal(
    url.href(),
    "https://chat.example/app/?settings=appearance&foo=1",
  );

  // Invalid/omitted section falls back to default.
  store.actions.openSettings();
  assert.equal(store.getView().settingsSection, "account");
  store.actions.openSettings("bogus" as never);
  assert.equal(store.getView().settingsSection, "account");

  // syncSettingsSection updates section + URL even while closed? (keeps open state)
  store.actions.syncSettingsSection("privacy");
  assert.equal(store.getView().settingsSection, "privacy");
  assert.equal(url.href(), "https://chat.example/app/?settings=privacy&foo=1");

  // closeSettings removes only the settings param; repeated close doesn't write.
  store.actions.closeSettings();
  assert.equal(store.getView().settingsOpen, false);
  assert.equal(url.href(), "https://chat.example/app/?foo=1");
  const writes = url.replaced.length;
  store.actions.closeSettings();
  assert.equal(url.replaced.length, writes);

  // Popstate-style sync (non-initial) opens settings and keeps search state.
  store.actions.openSearch();
  url.set("https://chat.example/app/?settings=audit&foo=1");
  store.actions.syncSettingsFromUrl();
  view = store.getView();
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "audit");
  assert.equal(view.searchOpen, true);

  // Template (non-live) never touches URL or initial deep link.
  const tplUrl = makeFakeUrl("https://chat.example/app/?settings=audit");
  const tpl = createChatStore({
    seed: buildChatSeed(),
    template: "chat",
    ports: { scheduler: sched.scheduler, clock: clock.clock, url: tplUrl.port },
  });
  assert.equal(tpl.getView().settingsOpen, false);
  assert.equal(tpl.getView().settingsSection, "account");
  tpl.actions.openSettings("account");
  tpl.actions.syncSettingsSection("general");
  tpl.actions.closeSettings();
  assert.equal(tplUrl.replaced.length, 0);
  tpl.dispose();

  // Live + invalid query does nothing.
  const invalidUrl = makeFakeUrl("https://chat.example/app/?settings=bogus");
  const invalid = createChatStore({
    seed: buildChatSeed(),
    ports: {
      scheduler: sched.scheduler,
      clock: clock.clock,
      url: invalidUrl.port,
    },
  });
  assert.equal(invalid.getView().settingsOpen, false);
  assert.equal(invalid.getView().settingsSection, "account");

  // URL port absent/null is safe.
  const nullUrl = createChatStore({
    seed: buildChatSeed(),
    ports: {
      scheduler: sched.scheduler,
      clock: clock.clock,
      url: {
        getHref: () => null,
        replaceHref: () => {
          throw new Error("nope");
        },
      },
    },
  });
  nullUrl.actions.openSettings("account");
  nullUrl.actions.closeSettings();
  assert.equal(nullUrl.getView().settingsOpen, false);

  // Profile save updates users + view; seed input stays isolated.
  const originalName = buildChatSeed().users.alex.name;
  store.actions.openSettings("account");
  store.actions.saveSettings("Alex Updated");
  view = store.getView();
  assert.equal(view.currentUser.name, "Alex Updated");
  assert.equal(view.usersView.alex.name, "Alex Updated");
  assert.equal(store.getContext().users.alex.name, "Alex Updated");
  assert.equal(store.getContext().seed.currentUser.name, originalName);
  assert.equal(view.toastMessage, "Profile saved");

  // signOut closes settings, removes URL param, sets toast.
  store.actions.signOut();
  view = store.getView();
  assert.equal(view.settingsOpen, false);
  assert.equal(view.toastMessage, "Signed out — demo only");
  assert.equal(new URL(url.href()).searchParams.has("settings"), false);

  // Toast helpers.
  store.actions.toastFromSettings("Saved from dialog");
  assert.equal(store.getView().toastMessage, "Saved from dialog");
  store.actions.setToast("Another");
  assert.equal(store.getView().toastMessage, "Another");
  store.actions.dismissToast();
  assert.equal(store.getView().toastMessage, null);
  store.actions.setToast("Again");
  store.actions.clearToast();
  assert.equal(store.getView().toastMessage, null);
});
