import { $, component$, useSignal, useVisibleTask$, type QRL } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Avatar } from "~/components/ui/Avatar";
import { Button } from "~/components/ui/Button";
import { Dialog } from "~/components/ui/Dialog";
import { Input } from "~/components/ui/Input";
import { cx } from "~/components/ui/cx";
import type { ChatRoom, ChatUser } from "../../primitives";

export interface InviteDialogProps {
  workspaceName: string;
  room: ChatRoom;
  users: Record<string, ChatUser>;
  currentUserId: string;
  onToast$: QRL<(message: string) => void>;
  onClose$: QRL<() => void>;
}

function mockInviteUrl(workspaceName: string, room: ChatRoom): string {
  const slug = (value: string) =>
    value
      .trim()
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, "") || "workspace";
  return `https://chat.local/${slug(workspaceName)}/${room.kind === "dm" ? "dm" : "invite"}/${slug(room.name)}`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* Fall through to textarea copy. */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** Invite modal for channels and voice rooms: copyable link + member picks. */
export const InviteDialog = component$<InviteDialogProps>((props) => {
  const link = useSignal(mockInviteUrl(props.workspaceName, props.room));
  const query = useSignal("");
  const selected = useSignal<Record<string, boolean>>({});
  const feedback = useSignal("");
  const copied = useSignal(false);

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    if (typeof window === "undefined") return;
    link.value = `${window.location.origin}/${mockInviteUrl(props.workspaceName, props.room)
      .replace(/^https?:\/\/[^/]+\//, "")}`;
  });

  const normalized = query.value.trim().toLowerCase();
  const candidates = Object.values(props.users)
    .filter((user) => user.id !== props.currentUserId)
    .filter((user) => {
      if (!normalized) return true;
      return (
        user.name.toLowerCase().includes(normalized) ||
        (user.handle ?? "").toLowerCase().includes(normalized)
      );
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const selectedIds = Object.entries(selected.value)
    .filter(([, checked]) => checked)
    .map(([id]) => id);

  const copyLink = $(async () => {
    const ok = await copyToClipboard(link.value);
    copied.value = ok;
    feedback.value = ok
      ? "Invite link copied to clipboard."
      : "Clipboard is blocked — select the link and copy manually.";
    if (ok) props.onToast$("Invite link copied");
  });

  const sendInvites = $(() => {
    if (selectedIds.length === 0) {
      feedback.value = "Pick at least one person to invite.";
      return;
    }
    const names = selectedIds
      .map((id) => props.users[id]?.name ?? "Member")
      .slice(0, 3)
      .join(", ");
    const more = selectedIds.length > 3 ? ` +${selectedIds.length - 3} more` : "";
    const target = props.room.kind === "voice" ? `${props.room.name} voice room` : `#${props.room.name}`;
    feedback.value = `Mock invite sent to ${names}${more} for ${target}.`;
    props.onToast$(`Invited ${selectedIds.length} to ${props.room.name}`);
    selected.value = {};
  });

  return (
    <Dialog
      open={true}
      onOpenChange$={(open) => {
        if (!open) props.onClose$();
      }}
      title={`Invite to ${props.room.kind === "voice" ? props.room.name : `#${props.room.name}`}`}
      description={`Share a link or pick workspace members to join in ${props.workspaceName}. Invites are simulated locally.`}
      size="lg"
    >
      <div class="flex flex-col gap-4">
        <div class="flex flex-col gap-1.5">
          <label
            for="invite-link-input"
            class="text-[12px] font-medium text-[var(--text-primary)]"
          >
            Invite link
          </label>
          <div class="flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-stretch">
            <input
              id="invite-link-input"
              type="text"
              readOnly
              value={link.value}
              onFocus$={(event) => (event.target as HTMLInputElement).select()}
              class="h-9 min-w-0 flex-1 basis-[240px] rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--surface-0)] px-2.5 font-mono text-[11px] text-[var(--text-secondary)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            />
            <Button variant="secondary" size="sm" class="max-sm:self-start" onClick$={() => void copyLink()}>
              <Icon name={copied.value ? "check" : "copy"} size={13} />
              {copied.value ? "Copied" : "Copy link"}
            </Button>
          </div>
        </div>

        <div class="flex flex-col gap-2">
          <div class="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span class="text-[12px] font-medium text-[var(--text-primary)]">Invite members</span>
            <span class="font-mono text-[10px] text-[var(--text-tertiary)]">
              {selectedIds.length} selected
            </span>
          </div>
          <Input
            type="search"
            placeholder="Search members"
            aria-label="Search members to invite"
            value={query.value}
            onValue$={(value) => {
              query.value = value;
            }}
            leading={<Icon name="search" size={14} />}
          />
          {candidates.length === 0 ? (
            <p class="m-0 rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] px-4 py-5 text-center text-[12px] text-[var(--text-secondary)]">
              No members match “{query.value.trim()}”.
            </p>
          ) : (
            <ul class="m-0 flex max-h-[min(260px,36dvh)] list-none flex-col gap-1 overflow-y-auto p-0">
              {candidates.map((user) => {
                const checked = !!selected.value[user.id];
                return (
                  <li key={user.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick$={() => {
                        selected.value = { ...selected.value, [user.id]: !checked };
                        feedback.value = "";
                      }}
                      class={cx(
                        "flex w-full items-center gap-2.5 rounded-[var(--radius-md)] border px-2.5 py-2 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
                        checked
                          ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                          : "border-[var(--border-subtle)] bg-[var(--surface-0)] hover:border-[var(--border-strong)]",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        class={cx(
                          "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
                          checked
                            ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--text-on-accent)]"
                            : "border-[var(--border-strong)]",
                        )}
                      >
                        {checked && <Icon name="check" size={11} />}
                      </span>
                      <Avatar name={user.name} tone={user.tone} size={28} />
                      <span class="min-w-0 flex-1">
                        <span class="block truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                          {user.name}
                        </span>
                        <span class="block truncate text-[11px] text-[var(--text-secondary)]">
                          {user.handle ? `@${user.handle}` : user.role || "Member"}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {feedback.value && (
          <p role="status" aria-live="polite" class="m-0 text-[11.5px] leading-snug text-[var(--text-secondary)]">
            {feedback.value}
          </p>
        )}

        <div class="flex items-center justify-end gap-2 max-sm:flex-col-reverse max-sm:items-stretch">
          <Button variant="ghost" size="sm" onClick$={() => props.onClose$()}>
            Close
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={selectedIds.length === 0}
            onClick$={() => void sendInvites()}
          >
            Send {selectedIds.length > 0 ? `${selectedIds.length} ` : ""}invite{selectedIds.length === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
});
