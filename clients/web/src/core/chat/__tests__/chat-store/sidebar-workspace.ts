/* Sidebar drawer, keyboard shortcut, workspace switch, and event-subscription tests. */
import assert from "node:assert/strict";
import test from "node:test";
import { buildChatSeed, harness } from "./harness.ts";

test("sidebar + search + keyboard shortcuts", () => {
  const { store } = harness();
  store.actions.openSidebar();
  assert.equal(store.getView().sidebarOpen, true);
  store.actions.threadsFromSidebar();
  let view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.threadOpen, true);
  assert.equal(view.activeThreadParentId, null);
  assert.equal(view.detailsOpen, false);

  store.actions.openSidebar();
  store.actions.mentionsFromSidebar();
  view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.searchOpen, true);
  assert.equal(view.searchQuery, "");
  assert.equal(view.searchScope, "messages");

  store.actions.openSidebar();
  store.actions.searchFromSidebar();
  view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.searchOpen, true);
  assert.equal(view.searchQuery, "design tokens");
  assert.equal(view.searchScope, "all");

  store.actions.openSidebar();
  store.actions.settingsFromSidebar("permissions");
  view = store.getView();
  assert.equal(view.sidebarOpen, false);
  assert.equal(view.settingsOpen, true);
  assert.equal(view.settingsSection, "permissions");
  assert.equal(view.searchOpen, false);

  store.actions.openSidebar();
  store.actions.closeSidebar();
  assert.equal(store.getView().sidebarOpen, false);

  // Keyboard: Escape priority + Ctrl/Cmd+K (live only).
  store.actions.closeSettings();
  store.actions.openSidebar();
  store.actions.openSearch();
  assert.equal(store.handleKeyDown("Escape"), false);
  assert.equal(store.getView().sidebarOpen, false);
  assert.equal(store.getView().searchOpen, true);
  store.handleKeyDown("Escape");
  assert.equal(store.getView().searchOpen, false);

  // Settings owns Escape (does not close via store key handler).
  store.actions.openSettings("account");
  store.handleKeyDown("Escape");
  assert.equal(store.getView().settingsOpen, true);
  store.actions.closeSettings();

  store.actions.openThread("m-design-07");
  store.handleKeyDown("Escape");
  assert.equal(store.getView().threadOpen, false);
  store.actions.toggleDetails();
  store.handleKeyDown("Escape");
  assert.equal(store.getView().detailsOpen, false);
  store.actions.setReply("m-design-01");
  store.handleKeyDown("Escape");
  assert.equal(store.getView().replyTarget, null);

  assert.equal(store.handleKeyDown("k", { metaKey: true }), true);
  assert.equal(store.getView().searchOpen, true);
  assert.equal(store.handleKeyDown("K", { ctrlKey: true }), true);
  assert.equal(store.getView().searchOpen, false);

  // Cmd+K does not open search while settings is open, but still prevents default.
  store.actions.openSettings("account");
  assert.equal(store.handleKeyDown("k", { metaKey: true }), true);
  assert.equal(store.getView().searchOpen, false);

  // Template previews ignore keyboard shortcuts.
  const tpl = harness(buildChatSeed(), { template: "chat" }).store;
  assert.equal(tpl.handleKeyDown("k", { metaKey: true }), true);
  assert.equal(tpl.getView().searchOpen, false);
  tpl.handleKeyDown("Escape");
  assert.equal(tpl.getView().sidebarOpen, false);
});

test("workspace switch + nav warm + events/subscribe", () => {
  const { store } = harness();
  const seen: string[] = [];
  const unsubscribe = store.subscribe((_ctx, event) =>
    seen.push(event?.type ?? "init"),
  );
  const events: string[] = [];
  const offEvent = store.onEvent((event) => events.push(event.type));
  store.actions.selectWorkspace("atlas");
  const view = store.getView();
  assert.equal(view.activeWorkspaceId, "atlas");
  assert.equal(view.activeWorkspaceName, "Atlas");
  assert.equal(view.toastMessage, "Switched to Atlas");
  store.actions.selectWorkspace("unknown");
  assert.equal(store.getView().activeWorkspaceId, "unknown");
  assert.equal(store.getView().activeWorkspaceName, "Chat");
  assert.equal(store.getView().toastMessage, "Switched to Atlas");
  store.actions.warmNav();
  assert.equal(store.getView().navWarm, true);
  assert.deepEqual(seen.slice(-3), [
    "room/workspaceSelect",
    "room/workspaceSelect",
    "nav/warm",
  ]);
  assert.deepEqual(events.slice(-3), [
    "room/workspaceSelect",
    "room/workspaceSelect",
    "nav/warm",
  ]);
  unsubscribe();
  offEvent();
  store.actions.clearToast();
  assert.equal(seen.length, 3);
  assert.equal(events.length, 3);
  assert.equal(store.getEvents().length, 4);
  store.dispose();
  store.actions.toggleMic();
  assert.equal(store.getView().micMuted, false);
});
