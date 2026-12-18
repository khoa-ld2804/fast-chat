import { component$, useComputed$, useSignal, useTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import {
  ROLE_LABELS,
  canEditWorkspace,
  roleCan,
  validateWorkspaceGeneral,
  workspaceInviteLink,
  type RoleId,
  type WorkspaceGeneralDraft,
  type WorkspaceState,
} from "~/core/permissions";
import {
  PanelCard,
  PanelHeader,
  PanelNotice,
  StatusLine,
  type MutationFeedback,
} from "./shared";

export interface WorkspaceGeneralPanelViewProps {
  class?: string;
  state: WorkspaceState;
  role: RoleId;
  onSave$: QRL<(draft: WorkspaceGeneralDraft) => MutationFeedback>;
}

/** Workspace/company name, icon, domain and invite link — persisted per workspace. */
export const WorkspaceGeneralPanelView = component$<WorkspaceGeneralPanelViewProps>((props) => {
  const name = useSignal(props.state.general.name);
  const icon = useSignal(props.state.general.icon);
  const domain = useSignal(props.state.general.domain);
  const inviteCode = useSignal(props.state.general.inviteCode);
  const feedback = useSignal("");
  const feedbackError = useSignal(false);
  const copied = useSignal(false);

  const editable = useComputed$(() => canEditWorkspace(props.state, props.role));
  const canShare = useComputed$(() =>
    roleCan(props.state, props.role, "workspace.invite_link"),
  );
  const saved = useComputed$(() => props.state.general);
  const inviteLink = useComputed$(() => workspaceInviteLink(props.state.general));
  const errors = useComputed$(() =>
    validateWorkspaceGeneral({
      name: name.value,
      icon: icon.value,
      domain: domain.value,
      inviteCode: inviteCode.value,
    }),
  );
  const hasErrors = useComputed$(() => Object.values(errors.value).some(Boolean));
  const dirty = useComputed$(() => {
    const current = props.state.general;
    return (
      name.value.trim() !== current.name ||
      icon.value.trim() !== current.icon ||
      domain.value.trim().toLowerCase() !== current.domain ||
      inviteCode.value.trim().toUpperCase() !== current.inviteCode
    );
  });

  // Re-sync the draft when saved details change (hydration, save, reset, role lock).
  useTask$(({ track }) => {
    const general = track(() => props.state.general);
    const canEdit = track(() => canEditWorkspace(props.state, props.role));
    name.value = general.name;
    icon.value = general.icon;
    domain.value = general.domain;
    inviteCode.value = general.inviteCode;
    if (!canEdit) {
      feedback.value = "";
      copied.value = false;
    }
  });

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PanelHeader
        title="General"
        description="Company/workspace name, icon, domain and invite link. Changes apply immediately across the app and persist in this browser."
      />

      {!editable.value ? (
        <PanelNotice
          tone="locked"
          title={`Read-only while previewing ${ROLE_LABELS[props.role]}`}
          message={
            props.role === "moderator"
              ? "Moderators can review workspace details and copy the invite link, but only Owners and Admins can change them."
              : "Only Owners and Admins with the Edit workspace profile permission can change workspace details. Switch the preview role to Owner or Admin to edit."
          }
        />
      ) : null}

      <PanelCard
        title="Workspace identity"
        description="How this workspace appears in the switcher and invites."
      >
        <div class="flex flex-col gap-4">
          <div class="flex items-center gap-3">
            <div
              aria-hidden="true"
              class="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-2)] font-display text-[20px] leading-none font-bold text-[var(--text-primary)]"
            >
              {icon.value.trim() || saved.value.icon}
            </div>
            <div class="min-w-0">
              <p class="m-0 truncate font-display text-[14px] font-bold tracking-[-0.01em] text-[var(--text-primary)]">
                {name.value.trim() || saved.value.name}
              </p>
              <p class="m-0 truncate font-mono text-[10.5px] text-[var(--text-tertiary)]">
                {(domain.value.trim().toLowerCase() || saved.value.domain) + ".chat.preview"}
              </p>
            </div>
          </div>

          <div class="grid gap-3 sm:grid-cols-[112px_minmax(0,1fr)]">
            <Input
              label="Icon"
              value={icon.value}
              onValue$={(value) => {
                icon.value = value;
                feedback.value = "";
              }}
              placeholder="C"
              maxLength={12}
              disabled={!editable.value}
              error={errors.value.icon}
              hint="1–2 characters"
            />
            <Input
              label="Workspace name"
              value={name.value}
              onValue$={(value) => {
                name.value = value;
                feedback.value = "";
              }}
              placeholder="Chat Studio"
              maxLength={48}
              disabled={!editable.value}
              error={errors.value.name}
              hint="Shown in the workspace switcher and invites."
            />
          </div>

          <Input
            label="Workspace domain"
            value={domain.value}
            onValue$={(value) => {
              domain.value = value;
              feedback.value = "";
            }}
            placeholder="chat-studio"
            maxLength={24}
            disabled={!editable.value}
            error={errors.value.domain}
            hint="Lowercase letters, numbers and hyphens; 3–24 characters."
            trailing={
              <span class="pr-2 font-mono text-[10.5px] whitespace-nowrap text-[var(--text-tertiary)]">
                .chat.preview
              </span>
            }
          />
        </div>
      </PanelCard>

      <PanelCard
        title="Invite link"
        description="Share this link to let people request to join. They start as Guests unless you pick another role."
      >
        <div class="flex flex-col gap-4">
          <div class="flex flex-col gap-2">
            <span class="text-[12.5px] leading-none font-medium text-[var(--text-primary)]">
              Link for new members
            </span>
            <div class="flex flex-wrap items-center gap-2">
              <code class="min-w-0 flex-1 basis-[200px] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-inset)] px-2.5 py-2 font-mono text-[11.5px] leading-snug break-all text-[var(--text-primary)]">
                {inviteLink.value}
              </code>
              <Button
                variant="secondary"
                size="sm"
                disabled={!canShare.value}
                aria-label="Copy invite link"
                onClick$={async () => {
                  const link = workspaceInviteLink(props.state.general);
                  try {
                    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
                      throw new Error("Clipboard unavailable");
                    }
                    await navigator.clipboard.writeText(link);
                    copied.value = true;
                    feedbackError.value = false;
                    feedback.value = "Invite link copied.";
                  } catch {
                    copied.value = false;
                    feedbackError.value = true;
                    feedback.value =
                      "Couldn't open the clipboard. Select the link and copy it manually.";
                  }
                }}
              >
                <Icon name={copied.value ? "check" : "copy"} size={13} />
                {copied.value ? "Copied" : "Copy link"}
              </Button>
            </div>
            <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
              {canShare.value
                ? "Mock link: it isn't live and doesn't leave this browser."
                : `Sharing invite links is restricted for ${ROLE_LABELS[props.role]}. Turn on “Share invite link” in Roles and permissions to preview it.`}
            </p>
          </div>

          <Input
            label="Invite code"
            value={inviteCode.value}
            onValue$={(value) => {
              inviteCode.value = value.toUpperCase();
              copied.value = false;
              feedback.value = "";
            }}
            placeholder="7F3A-K9Q2"
            maxLength={24}
            disabled={!editable.value}
            error={errors.value.inviteCode}
            hint="6–24 uppercase letters, numbers or hyphens. A new code replaces the old link."
            class="max-w-[260px]"
          />
        </div>
      </PanelCard>

      <div class="flex flex-col gap-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <StatusLine message={feedback.value} tone={feedbackError.value ? "error" : "ok"} />
          <div class="flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={!editable.value || !dirty.value}
              onClick$={() => {
                name.value = props.state.general.name;
                icon.value = props.state.general.icon;
                domain.value = props.state.general.domain;
                inviteCode.value = props.state.general.inviteCode;
                feedback.value = "";
                copied.value = false;
              }}
            >
              Discard changes
            </Button>
            <Button
              variant="primary"
              size="sm"
              class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
              disabled={!editable.value || !dirty.value || hasErrors.value}
              onClick$={async () => {
                const result = await props.onSave$({
                  name: name.value,
                  icon: icon.value,
                  domain: domain.value,
                  inviteCode: inviteCode.value,
                });
                if (!result.ok) {
                  feedbackError.value = true;
                  feedback.value = result.error ?? "Couldn't save workspace details.";
                  return;
                }
                if (result.changed) {
                  feedbackError.value = false;
                  feedback.value = "Workspace details saved.";
                } else {
                  feedbackError.value = false;
                  feedback.value = "No changes to save.";
                }
              }}
            >
              Save changes
            </Button>
          </div>
        </div>
        <p class="m-0 text-[11.5px] leading-relaxed text-[var(--text-tertiary)]">
          Saved to the local mock backend in this browser. Use “Reset preview data” in Danger zone
          to restore the original workspace details.
        </p>
      </div>
    </div>
  );
});
