/* Pure validation and deterministic naming helpers for workspaces/companies. */
import { validateWorkspaceGeneral } from "../permissions/checks";
import { DOMAIN_PATTERN, INVITE_CODE_PATTERN } from "../permissions/validators";
import type { WorkspaceGeneralDraft, WorkspaceGeneralErrors } from "../permissions/types";
import {
  CHANNEL_CATEGORY_BY_KIND,
  CREATABLE_CHANNEL_KINDS,
  DEFAULT_CHANNEL_KIND,
  WORKSPACE_CHANNEL_NAME_MAX,
  WORKSPACE_CHANNEL_NAME_MIN,
  WORKSPACE_CHANNEL_TOPIC_MAX,
  WORKSPACE_TONES,
} from "./constants";
import type {
  WorkspaceChannelKind,
  WorkspaceCreateChannelKind,
  WorkspaceRecord,
  WorkspaceTone,
} from "./types";

const NAME_MIN = 2;
const NAME_MAX = 40;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isWorkspaceTone(value: unknown): value is WorkspaceTone {
  return typeof value === "string" && (WORKSPACE_TONES as readonly string[]).includes(value);
}

export function isWorkspaceChannelKind(value: unknown): value is WorkspaceChannelKind {
  return (
    value === "text" ||
    value === "voice" ||
    value === "forum" ||
    value === "document" ||
    value === "dm"
  );
}

export function isCreateChannelKind(value: unknown): value is WorkspaceCreateChannelKind {
  return typeof value === "string" && (CREATABLE_CHANNEL_KINDS as readonly string[]).includes(value);
}

export function isInviteCode(value: unknown): value is string {
  return typeof value === "string" && INVITE_CODE_PATTERN.test(value);
}

export function isWorkspaceDomain(value: unknown): value is string {
  return typeof value === "string" && DOMAIN_PATTERN.test(value);
}

/** Deterministic FNV-ish hash used for tones, invite codes and default domains. */
export function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

export function toneForWorkspaceId(id: string): WorkspaceTone {
  return WORKSPACE_TONES[hashString(id) % WORKSPACE_TONES.length] ?? "neutral";
}

export function slugifyWorkspaceId(raw: string, fallback = "workspace"): string {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || fallback;
}

/** "Product Ops" -> "PO", "Atlas" -> "A"; mirrors the create dialog preview. */
export function initialsForWorkspaceName(raw: string): string {
  const parts = raw.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return Array.from(parts[0]!).slice(0, 2).join("").toUpperCase();
  return `${Array.from(parts[0]!)[0] ?? ""}${Array.from(parts[parts.length - 1]!)[0] ?? ""}`.toUpperCase();
}

/** Trim, collapse whitespace and enforce the create/rename length limit. */
export function normalizeWorkspaceName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

export function validateWorkspaceName(
  raw: string,
  existing: readonly WorkspaceRecord[] = [],
  ignoreId?: string,
): string | null {
  const name = normalizeWorkspaceName(raw);
  if (name.length < NAME_MIN) return "Use at least 2 characters.";
  if (name.length > NAME_MAX) return `Keep the workspace name under ${NAME_MAX} characters.`;
  const duplicate = existing.some(
    (workspace) =>
      workspace.id !== ignoreId && workspace.name.toLowerCase() === name.toLowerCase(),
  );
  if (duplicate) return "You already belong to a workspace with that name.";
  return null;
}

export function validateWorkspaceIcon(raw: string): string | null {
  const length = Array.from(raw.trim()).length;
  if (length < 1) return "Add a letter, initial or single emoji.";
  if (length > 2) return "Use 1–2 characters: a letter, initials or a single emoji.";
  return null;
}

/** Normalized channel slug mirroring CreateChannelDialog: lowercase, hyphenated. */
export function normalizeChannelName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-_]/g, "")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, WORKSPACE_CHANNEL_NAME_MAX);
}

export function validateChannelName(
  raw: string,
  existingNames: readonly string[] = [],
  ignoreName?: string,
): string | null {
  const name = normalizeChannelName(raw);
  if (name.length < WORKSPACE_CHANNEL_NAME_MIN) {
    return `Use at least ${WORKSPACE_CHANNEL_NAME_MIN} letters, numbers, hyphens or underscores.`;
  }
  if (name.length > WORKSPACE_CHANNEL_NAME_MAX) {
    return `Keep the channel name under ${WORKSPACE_CHANNEL_NAME_MAX} characters.`;
  }
  const duplicate = existingNames.some(
    (existing) =>
      existing.toLowerCase() === name && existing.toLowerCase() !== ignoreName?.toLowerCase(),
  );
  if (duplicate) return `#${name} already exists in this workspace.`;
  return null;
}

export function validateChannelTopic(raw: string): string | null {
  return raw.trim().length > WORKSPACE_CHANNEL_TOPIC_MAX
    ? `Keep the topic under ${WORKSPACE_CHANNEL_TOPIC_MAX} characters.`
    : null;
}

export function defaultChannelCategory(kind: WorkspaceChannelKind): string {
  return CHANNEL_CATEGORY_BY_KIND[kind] ?? "Channels";
}

export function resolveChannelKind(kind: unknown): WorkspaceCreateChannelKind {
  return isCreateChannelKind(kind) ? kind : DEFAULT_CHANNEL_KIND;
}

/** Existing create-dialog semantics for the general panel, plus cross-workspace duplicates. */
export function validateWorkspaceGeneralDraft(
  draft: WorkspaceGeneralDraft,
  existing: readonly WorkspaceRecord[] = [],
  workspaceId?: string,
): WorkspaceGeneralErrors {
  const errors: WorkspaceGeneralErrors = { ...validateWorkspaceGeneral(draft) };
  const name = normalizeWorkspaceName(draft.name);
  if (
    !errors.name &&
    existing.some(
      (workspace) =>
        workspace.id !== workspaceId && workspace.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    errors.name = "You already belong to a workspace with that name.";
  }
  const domain = draft.domain.trim().toLowerCase();
  if (
    !errors.domain &&
    existing.some((workspace) => workspace.id !== workspaceId && workspace.domain === domain)
  ) {
    errors.domain = "Another workspace already uses this domain.";
  }
  return errors;
}

/** Defaults or pads a slug so it matches the 3–24 char domain rule. */
export function domainFromWorkspaceName(rawName: string): string {
  let base = slugifyWorkspaceId(rawName, "workspace").replace(/[^a-z0-9-]/g, "");
  base = base.slice(0, 24);
  if (base.length < 3) base = `${base || "work"}space`.slice(0, 24);
  while (base.length < 3) base += "x";
  if (!DOMAIN_PATTERN.test(base)) {
    const trimmed = base.replace(/^-+|-+$/g, "") || "workspace";
    base = trimmed.length >= 3 ? trimmed.slice(0, 24) : `${trimmed}-workspace`.slice(0, 24);
  }
  return base;
}

export function uniqueWorkspaceDomain(
  rawName: string,
  existingDomains: readonly string[],
): string {
  const base = domainFromWorkspaceName(rawName);
  if (!existingDomains.includes(base)) return base;
  for (let suffix = 2; suffix < 100; suffix += 1) {
    const tail = `-${suffix}`;
    const candidate = `${base.slice(0, 24 - tail.length).replace(/-+$/g, "")}${tail}`;
    if (!existingDomains.includes(candidate)) return candidate;
  }
  return base;
}

/** Deterministic invite code matching the 6–24 uppercase alnum/dash rule. */
export function generateInviteCode(workspaceId: string, existingCodes: readonly string[] = []): string {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const hash = hashString(`${workspaceId}:${attempt}`);
    const left = (hash & 0xffff).toString(36).toUpperCase().padStart(4, "0").slice(-4);
    const right = ((hash >>> 16) & 0xffff).toString(36).toUpperCase().padStart(4, "0").slice(-4);
    const code = `${left}-${right}`;
    if (isInviteCode(code) && !existingCodes.includes(code)) return code;
  }
  return "WORK-SPACE";
}

/** Normalize parsed/persisted identity fields with safe fallbacks. */
export function normalizeInviteCode(raw: unknown, workspaceId: string, existingCodes: readonly string[]): string {
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (isInviteCode(code) && !existingCodes.includes(code)) return code;
  return generateInviteCode(workspaceId, existingCodes);
}
