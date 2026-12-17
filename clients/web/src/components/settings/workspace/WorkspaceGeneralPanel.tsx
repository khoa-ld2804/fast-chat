import { component$, useComputed$, useSignal, useTask$ } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import {
  ROLE_LABELS,
  canEditWorkspace,
  roleCan,
  saveWorkspaceState,
  updateWorkspaceGeneral,
  usePreviewRole,
  useWorkspaceState,
  validateWorkspaceGeneral,
  workspaceInviteLink,
} from "~/lib/permissions";
import {
  PanelCard,
  PanelHeader,
  PanelNotice,
  StatusLine,
  type PanelProps,
} from "./shared";

/** Workspace name, icon, domain and invite link — editable in preview, persisted locally. */
export const WorkspaceGeneralPanel = component$<PanelProps>((props) => {
  const state = useWorkspaceState();
  const role = usePreviewRole();

  const name = useSignal(state.value.general.name);
  const icon = useSignal(state.value.general.icon);
  const domain = useSignal(state.value.general.domain);
  const inviteCode = useSignal(state.value.general.inviteCode);
  const feedback = useSignal("");
  const feedbackError = useSignal(false);
  const copied = useSignal(false);

  const editable = useComputed$(() => canEditWorkspace(state.value, role.value));
  const canShare = useComputed$(() => roleCan(state.value, role.value, "workspace.invite_link"));
  const saved = useComputed$(() => state.value.general);
  const inviteLink = useComputed$(() => workspaceInviteLink(state.value.general));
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
    const current = state.value.general;
    return (
      name.value.trim() !== current.name ||
      icon.value.trim() !== current.icon ||
      domain.value.trim().toLowerCase() !== current.domain ||
      inviteCode.value.trim().toUpperCase() !== current.inviteCode
    );
  });

  // Re-sync the draft when saved details change (hydration, save, reset, role lock).
  useTask$(({ track }) => {
    const general = track(() => state.value.general);
    const canEdit = track(() => canEditWorkspace(state.value, role.value));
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
        description="Workspace name, icon and invite link. Changes save in this browser for the preview only."
      />

      {!editable.value ? (
        <PanelNotice
          tone="locked"
          title={`Read-only while previewing ${ROLE_LABELS[role.value]}`}
          message={
            role.value === "moderator"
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
                  const link = workspaceInviteLink(state.value.general);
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
                ? "Preview only: the link isn't live and doesn't leave this browser."
                : `Sharing invite links is restricted for ${ROLE_LABELS[role.value]}. Turn on “Share invite link” in Roles and permissions to preview it.`}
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
          <div class="flex shrink-0 items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              disabled={!editable.value || !dirty.value}
              onClick$={() => {
                name.value = state.value.general.name;
                icon.value = state.value.general.icon;
                domain.value = state.value.general.domain;
                inviteCode.value = state.value.general.inviteCode;
                feedback.value = "";
                copied.value = false;
              }}
            >
              Discard changes
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!editable.value || !dirty.value || hasErrors.value}
              onClick$={() => {
                const result = updateWorkspaceGeneral(state.value, role.value, {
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
                  state.value = saveWorkspaceState(result.state);
                  feedbackError.value = false;
                  feedback.value = "Workspace details saved for this preview.";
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
          Preview only: nothing is sent to a server. Use “Reset workspace preview” in Danger zone
          to restore the original mock details.
        </p>
      </div>
    </div>
  );
});
