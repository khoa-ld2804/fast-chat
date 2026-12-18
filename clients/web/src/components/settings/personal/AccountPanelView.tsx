import { $, component$, useSignal, useTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import type { ChatUser } from "~/components/chat/primitives";
import { avatarPresence, presenceDot } from "~/components/settings/presence";
import {
  PRESENCE_LABELS,
  PRESENCE_OPTIONS,
  normalizeHandle,
  type PresenceStatus,
  type ProfileSettings,
} from "~/core/settings";
import {
  Feedback,
  PersonalHeader,
  SettingRow,
  SettingsCard,
  controlRing,
  type PersonalPanelProps,
} from "./shared";

export interface AccountPanelViewProps extends PersonalPanelProps {
  currentUser: ChatUser;
  profile: ProfileSettings;
  onCommitProfile$: QRL<(profile: ProfileSettings) => void>;
  onSave$: QRL<(name: string) => void>;
  onSignOut$: QRL<() => void>;
}

const BIO_MAX = 160;
const STATUS_MAX = 80;

/** Account & Profile — presentational profile draft with explicit Save. */
export const AccountPanelView = component$<AccountPanelViewProps>((props) => {
  const name = useSignal("");
  const handle = useSignal("");
  const bio = useSignal("");
  const statusNote = useSignal("");
  const presence = useSignal<PresenceStatus>("online");
  const feedback = useSignal("");

  useTask$(({ track }) => {
    const profile = track(() => props.profile);
    name.value = profile.displayName;
    handle.value = profile.handle;
    bio.value = profile.bio;
    statusNote.value = profile.statusNote;
    presence.value = profile.presence;
  });

  const savedProfile = props.profile;
  const trimmedName = name.value.trim();
  const normalizedHandle = normalizeHandle(handle.value, savedProfile.handle);
  const canSave = trimmedName.length > 0;
  const dirty =
    trimmedName !== savedProfile.displayName ||
    normalizedHandle !== savedProfile.handle ||
    bio.value.trim() !== savedProfile.bio ||
    statusNote.value.trim() !== savedProfile.statusNote ||
    presence.value !== savedProfile.presence;

  const resetDraft = $(() => {
    const saved = props.profile;
    name.value = saved.displayName;
    handle.value = saved.handle;
    bio.value = saved.bio;
    statusNote.value = saved.statusNote;
    presence.value = saved.presence;
    feedback.value = "";
  });

  const saveProfile = $(() => {
    const nextName = name.value.trim();
    if (!nextName) return;
    const nextHandle = normalizeHandle(handle.value, props.profile.handle);
    props.onCommitProfile$({
      displayName: nextName,
      handle: nextHandle,
      bio: bio.value.trim(),
      statusNote: statusNote.value.trim(),
      presence: presence.value,
    });
    handle.value = nextHandle;
    bio.value = bio.value.trim();
    statusNote.value = statusNote.value.trim();
    feedback.value = "Profile saved";
    props.onSave$(nextName);
  });

  const previewName = trimmedName || props.currentUser.name;
  const previewHandle = normalizedHandle || props.currentUser.handle || "alex";

  return (
    <div class={cx("flex flex-col gap-5", props.class)}>
      <PersonalHeader
        title="Account & Profile"
        description="How you appear across workspaces. Nothing leaves this browser — changes save for the preview only."
        meta="Personal"
      />

      <SettingsCard
        title="Profile"
        description="Your display name is committed with Save profile; everything else saves at the same time."
      >
        <div class="flex flex-col gap-4">
          <div class="flex items-center gap-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--surface-0)] p-3">
            <Avatar
              name={previewName}
              size={44}
              tone={props.currentUser.tone ?? "accent"}
              presence={avatarPresence(presence.value)}
              presenceRing="ring-[var(--surface-0)]"
            />
            <div class="min-w-0">
              <div class="truncate text-[14px] font-semibold leading-tight text-[var(--text-primary)]">
                {previewName}
              </div>
              <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] leading-tight text-[var(--text-secondary)]">
                <span class="font-mono text-[11px]">@{previewHandle}</span>
                {props.currentUser.role ? <span>{props.currentUser.role}</span> : null}
                <span class="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    class={cx("size-1.5 rounded-full", presenceDot[presence.value])}
                  />
                  {PRESENCE_LABELS[presence.value]}
                </span>
              </div>
            </div>
          </div>

          <div class="grid gap-3.5 sm:grid-cols-2">
            <Input
              label="Display name"
              value={name.value}
              maxLength={48}
              placeholder="Your name"
              hint="Shown beside your messages."
              onValue$={(value) => {
                name.value = value;
                feedback.value = "";
              }}
            />
            <Input
              label="Handle"
              value={handle.value}
              maxLength={32}
              placeholder="alex"
              hint={`Used for mentions as @${previewHandle}. Letters, numbers, dots and dashes.`}
              onValue$={(value) => {
                handle.value = value;
                feedback.value = "";
              }}
            />
          </div>

          <div class="flex flex-col gap-1.5">
            <label
              for="settings-account-bio"
              class="text-[12.5px] font-medium text-[var(--text-primary)]"
            >
              Bio
            </label>
            <textarea
              id="settings-account-bio"
              rows={2}
              maxLength={BIO_MAX}
              value={bio.value}
              placeholder="A short line about you"
              onInput$={(_, el) => {
                bio.value = el.value;
                feedback.value = "";
              }}
              class={cx(
                "min-h-[60px] w-full resize-none rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent-border)]",
                controlRing,
              )}
            />
            <span class="text-[11.5px] leading-snug text-[var(--text-tertiary)]">
              {bio.value.length}/{BIO_MAX} characters · shown on your profile card.
            </span>
          </div>

          <div class="grid gap-3.5 sm:grid-cols-2">
            <div class="flex flex-col gap-1.5">
              <label
                for="settings-account-status"
                class="text-[12.5px] font-medium text-[var(--text-primary)]"
              >
                Status note
              </label>
              <input
                id="settings-account-status"
                type="text"
                maxLength={STATUS_MAX}
                value={statusNote.value}
                placeholder="What are you up to?"
                onInput$={(_, el) => {
                  statusNote.value = el.value;
                  feedback.value = "";
                }}
                class={cx(
                  "h-9 w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-3 text-[12.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors duration-150 hover:border-[var(--border-strong)] focus:border-[var(--accent-border)]",
                  controlRing,
                )}
              />
              <span class="text-[11.5px] leading-snug text-[var(--text-tertiary)]">
                Cleared means your presence label is shown instead.
              </span>
            </div>
            <div class="flex flex-col gap-1.5">
              <span class="text-[12.5px] font-medium text-[var(--text-primary)]">Presence</span>
              <div role="group" aria-label="Presence" class="grid grid-cols-2 gap-1.5">
                {PRESENCE_OPTIONS.map((option) => {
                  const active = presence.value === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      title={option.hint}
                      onClick$={() => {
                        presence.value = option.id;
                        feedback.value = "";
                      }}
                      class={cx(
                        "inline-flex h-9 items-center gap-2 rounded-[var(--radius-sm)] border px-2.5 text-left text-[12px] font-semibold transition-colors duration-150",
                        controlRing,
                        active
                          ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-0)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        class={cx("size-2 shrink-0 rounded-full", presenceDot[option.id])}
                      />
                      <span class="truncate">{option.label}</span>
                      {active ? (
                        <Icon name="check" size={11} strokeWidth={2.5} class="ml-auto shrink-0" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </SettingsCard>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <Feedback message={feedback.value} />
        <div class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <Button
            class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
            variant="ghost"
            size="sm"
            disabled={!dirty}
            onClick$={() => resetDraft()}
          >
            Discard changes
          </Button>
          <Button
            class="h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight"
            variant="primary"
            size="sm"
            disabled={!dirty || !canSave}
            onClick$={() => saveProfile()}
          >
            Save profile
          </Button>
        </div>
      </div>

      <SettingsCard title="Session" description="Controls for this browser session.">
        <SettingRow
          label="Sign out"
          description="Ends this local session and returns to the sign-in view. Nothing is sent to a server."
        >
          <Button variant="secondary" size="sm" class="mt-0.5 shrink-0 h-auto! min-h-8 max-w-full shrink! whitespace-normal! py-1 text-center leading-tight" onClick$={() => props.onSignOut$()}>
            Sign out
          </Button>
        </SettingRow>
      </SettingsCard>
    </div>
  );
});
