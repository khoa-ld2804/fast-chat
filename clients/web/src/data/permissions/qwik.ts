/* Workspace + preview-role persistence and reactive hooks (SSR-safe). */
import { isBrowser, useSignal, useVisibleTask$, type Signal } from "@qwik.dev/core";
import { createDefaultWorkspaceState, normalizeWorkspaceState, parseWorkspaceState } from "~/core/permissions/seed";
import type { RoleId, WorkspaceState } from "~/core/permissions/types";
import { isRoleId } from "~/core/permissions/validators";

export const WORKSPACE_STORAGE_KEY = "chat.workspace.v1";
export const WORKSPACE_EVENT = "chat:workspace-change";
export const PREVIEW_ROLE_STORAGE_KEY = "chat.preview.role";
export const PREVIEW_ROLE_EVENT = "chat:preview-role-change";

export const DEFAULT_PREVIEW_ROLE: RoleId = "owner";
export const OWNER_ROLE_ID: RoleId = "owner";

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

export function loadWorkspaceState(): WorkspaceState {
  if (!isBrowser) return createDefaultWorkspaceState();
  try {
    return parseWorkspaceState(localStorage.getItem(WORKSPACE_STORAGE_KEY));
  } catch {
    return createDefaultWorkspaceState();
  }
}

/** Persist and notify every mounted workspace panel in this tab. */
export function saveWorkspaceState(state: WorkspaceState): WorkspaceState {
  const normalized = normalizeWorkspaceState(state);
  if (!isBrowser) return normalized;
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    /* Storage can be unavailable; the live state still updates in this tab. */
  }
  window.dispatchEvent(
    new CustomEvent<WorkspaceState>(WORKSPACE_EVENT, { detail: normalized }),
  );
  return normalized;
}

/** Clear stored workspace edits and restore deterministic defaults. */
export function resetWorkspaceState(): WorkspaceState {
  const fresh = createDefaultWorkspaceState();
  if (!isBrowser) return fresh;
  try {
    localStorage.removeItem(WORKSPACE_STORAGE_KEY);
  } catch {
    /* Ignore unavailable storage. */
  }
  window.dispatchEvent(new CustomEvent<WorkspaceState>(WORKSPACE_EVENT, { detail: fresh }));
  return fresh;
}

export function parsePreviewRole(raw: string | null): RoleId {
  return isRoleId(raw) ? raw : DEFAULT_PREVIEW_ROLE;
}

export function loadPreviewRole(): RoleId {
  if (!isBrowser) return DEFAULT_PREVIEW_ROLE;
  try {
    return parsePreviewRole(localStorage.getItem(PREVIEW_ROLE_STORAGE_KEY));
  } catch {
    return DEFAULT_PREVIEW_ROLE;
  }
}

export function savePreviewRole(role: RoleId): void {
  if (!isBrowser) return;
  try {
    localStorage.setItem(PREVIEW_ROLE_STORAGE_KEY, role);
  } catch {
    /* Ignore unavailable storage. */
  }
  window.dispatchEvent(new CustomEvent<RoleId>(PREVIEW_ROLE_EVENT, { detail: role }));
}

/* ------------------------------------------------------------------ */
/* Reactive hooks (SSR default → hydrated from localStorage)           */
/* ------------------------------------------------------------------ */

/** Reactive workspace state shared by all panels via events + storage. */
export function useWorkspaceState(): Signal<WorkspaceState> {
  const state = useSignal<WorkspaceState>(createDefaultWorkspaceState());
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: WorkspaceState) => {
      state.value = next ?? loadWorkspaceState();
    };
    sync();
    const onState = (event: Event) => {
      sync(normalizeWorkspaceState((event as CustomEvent<unknown>).detail));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== WORKSPACE_STORAGE_KEY) return;
      state.value = parseWorkspaceState(event.newValue);
    };
    window.addEventListener(WORKSPACE_EVENT, onState);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(WORKSPACE_EVENT, onState);
      window.removeEventListener("storage", onStorage);
    });
  });
  return state;
}

/** Reactive "Preview as" role; defaults to Owner so SSR renders the full editor. */
export function usePreviewRole(): Signal<RoleId> {
  const role = useSignal<RoleId>(DEFAULT_PREVIEW_ROLE);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (!isBrowser) return;
    const sync = (next?: RoleId) => {
      role.value = next ?? loadPreviewRole();
    };
    sync();
    const onRole = (event: Event) => {
      const detail = (event as CustomEvent<unknown>).detail;
      role.value = isRoleId(detail) ? detail : DEFAULT_PREVIEW_ROLE;
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PREVIEW_ROLE_STORAGE_KEY) return;
      role.value = parsePreviewRole(event.newValue);
    };
    window.addEventListener(PREVIEW_ROLE_EVENT, onRole);
    window.addEventListener("storage", onStorage);
    cleanup(() => {
      window.removeEventListener(PREVIEW_ROLE_EVENT, onRole);
      window.removeEventListener("storage", onStorage);
    });
  });
  return role;
}
