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

export const DEFAULT_SEARCH = "design tokens";
