/* Initial directory loading with pre-workspace legacy rename migration. */
import { parseWorkspaceState } from "../../../core/permissions/seed.ts";
import type { WorkspaceGeneralDraft } from "../../../core/permissions/types.ts";
import {
  updateWorkspaceGeneral,
  workspaceGeneral,
  type WorkspaceDirectory,
} from "../../../core/workspace/index.ts";
import {
  loadDirectoryFromStorage,
  workspaceHasStoredDirectory,
  type WorkspaceKeyValueStorage,
} from "../storage.ts";

export interface InitialDirectoryMigration {
  directory: WorkspaceDirectory;
  migratedLegacy: boolean;
  migratedGeneral: WorkspaceGeneralDraft | null;
}

/** Preserve a pre-workspace legacy rename during first migration. */
export function loadInitialWorkspaceDirectory(
  storage: WorkspaceKeyValueStorage | null,
): InitialDirectoryMigration {
  const stored = loadDirectoryFromStorage(storage);
  let migratedLegacy = false;
  let migratedGeneral: WorkspaceGeneralDraft | null = null;
  if (!storage || workspaceHasStoredDirectory(storage)) {
    return { directory: stored, migratedLegacy, migratedGeneral };
  }
  try {
    const rawLegacy = storage.getItem("chat.workspace.v1");
    if (!rawLegacy) return { directory: stored, migratedLegacy, migratedGeneral };
    const legacy = parseWorkspaceState(rawLegacy);
    const chat = stored.workspaces.find((workspace) => workspace.id === "chat");
    if (!chat) return { directory: stored, migratedLegacy, migratedGeneral };
    migratedLegacy = true;
    const migrated = updateWorkspaceGeneral(stored, "chat", {
      name: legacy.general.name,
      icon: legacy.general.icon,
      domain: legacy.general.domain,
      inviteCode: legacy.general.inviteCode,
    });
    if (migrated.ok && migrated.changed && migrated.workspace) {
      migratedGeneral = workspaceGeneral(migrated.workspace);
      return { directory: migrated.directory, migratedLegacy, migratedGeneral };
    }
    return {
      directory: migrated.ok ? migrated.directory : stored,
      migratedLegacy,
      migratedGeneral,
    };
  } catch {
    return { directory: stored, migratedLegacy, migratedGeneral };
  }
}
