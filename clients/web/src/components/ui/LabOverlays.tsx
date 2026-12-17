import { $, component$, useSignal } from "@qwik.dev/core";
import { Icon } from "~/components/Icon";
import { Badge } from "./Badge";
import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { IconButton } from "./IconButton";
import { Input } from "./Input";
import { Kbd } from "./Kbd";
import { Switch } from "./Switch";
import { Toast, ToastStack, type ToastTone } from "./Toast";
import { Tooltip } from "./Tooltip";
import { LabSection, Specimen } from "./LabShell";

type IconName = Parameters<typeof Icon>[0]["name"];

interface StackToast {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  icon?: IconName | null;
}

const TOAST_TEMPLATES: Array<Omit<StackToast, "id">> = [
  { title: "Message pinned", description: "Pinned to #design-review.", tone: "neutral", icon: "pin" },
  { title: "Link copied", description: "Anyone in Design team can open it.", tone: "success", icon: "copy" },
  {
    title: "You're offline",
    description: "Messages will send once the connection returns.",
    tone: "warning",
    icon: "alert-circle",
  },
  {
    title: "Message failed to send",
    description: "Check your connection, then retry.",
    tone: "danger",
    icon: "alert-circle",
  },
  {
    title: "Invite sent",
    description: "Mina Park can now join Design team.",
    tone: "success",
    icon: "user-plus",
  },
];

const focusableBadge =
  "inline-flex rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]";

/** 09 — Dialog, toasts and tooltips. */
export const LabOverlays = component$(() => {
  const dialogOpen = useSignal(false);
  const toasts = useSignal<StackToast[]>([]);
  const toastSeq = useSignal(0);

  const pushToast = $(() => {
    const seq = toastSeq.value;
    const template = TOAST_TEMPLATES[seq % TOAST_TEMPLATES.length]!;
    toastSeq.value = seq + 1;
    toasts.value = [...toasts.value.slice(-2), { ...template, id: `toast-${seq + 2}` }];
  });

  const dismissToast = $((id: string) => {
    toasts.value = toasts.value.filter((toast) => toast.id !== id);
  });

  return (
    <LabSection
      id="overlays"
      index="09"
      title="Overlays & feedback"
      intro="Overlays borrow weight from shadow rather than heavy borders. Dialogs interrupt deliberately and return focus where it started; toasts confirm quietly in the corner; tooltips explain the unlabeled."
    >
      <Specimen
        label="dialog"
        caption="Focus moves to the first field on open, Tab cycles inside the panel, and Esc or a backdrop click closes it."
      >
        <div class="flex flex-wrap items-center gap-3">
          <Button
            onClick$={() => {
              dialogOpen.value = true;
            }}
          >
            <Icon name="plus" size={15} />
            Open dialog
          </Button>
          <Button
            variant="secondary"
            onClick$={() => {
              dialogOpen.value = true;
            }}
          >
            Create a room…
          </Button>
          <span class="text-[12px] text-[var(--text-tertiary)]">
            Try <Kbd>Esc</Kbd> or <Kbd>Tab</Kbd> while it is open.
          </span>
        </div>

        <Dialog
          open={dialogOpen.value}
          onOpenChange$={(open) => {
            dialogOpen.value = open;
          }}
          title="Create a room"
          description="Rooms are where conversations live. You can change these details later."
          footer={
            <>
              <Button
                variant="ghost"
                onClick$={() => {
                  dialogOpen.value = false;
                }}
              >
                Cancel
              </Button>
              <Button
                onClick$={() => {
                  dialogOpen.value = false;
                }}
              >
                Create room
              </Button>
            </>
          }
        >
          <div class="flex flex-col gap-3.5">
            <Input
              label="Room name"
              name="room-name"
              defaultValue="launch-planning"
              hint="Lowercase letters, numbers and dashes."
            />
            <Input label="Topic" name="room-topic" placeholder="What is this room for?" />
            <Switch
              label="Make this room private"
              description="Only invited members can read or join."
              class="mt-0.5"
            />
          </div>
        </Dialog>
      </Specimen>

      <Specimen
        label="toast"
        caption="One line of outcome plus optional detail. Tone colors the edge and the icon chip; nothing else."
      >
        <div class="grid gap-2.5 md:grid-cols-2">
          <Toast
            tone="success"
            icon="check"
            title="Room created"
            description="#launch-planning is ready for its first message."
          />
          <Toast
            tone="warning"
            icon="alert-circle"
            title="Connection is slow"
            description="Messages may take a moment to arrive."
          />
          <Toast
            tone="danger"
            icon="alert-circle"
            title="Upload failed"
            description="brand-assets.zip is larger than the 25 MB limit."
          />
          <Toast
            tone="info"
            icon="sparkles"
            title="Tip"
            description="Press ⌘K to jump to any room or person."
          />
        </div>
      </Specimen>

      <Specimen
        label="toast.stack"
        caption="A contained sample on the right. The live ToastStack anchors to the bottom-right of the viewport: press Send test toast to push one, three at most, and dismiss it from the stack."
      >
        <div class="flex flex-col gap-3.5">
          <div class="flex flex-wrap items-center gap-3">
            <Button variant="secondary" size="sm" onClick$={() => pushToast()}>
              <Icon name="bell" size={15} />
              Send test toast
            </Button>
            <span class="font-mono text-[11px] text-[var(--text-tertiary)]" aria-live="polite">
              live stack · {toasts.value.length} / 3
            </span>
          </div>
          <div class="relative h-[264px] overflow-hidden rounded-[var(--radius-lg)] bg-[var(--surface-0)]">
            <span class="absolute top-4 left-4 font-mono text-[10.5px] text-[var(--text-tertiary)]">
              sample · stack grows upward from the corner
            </span>
            <div class="absolute right-4 bottom-4 flex w-[min(290px,calc(100%-2rem))] flex-col gap-2.5">
              <Toast
                tone="neutral"
                icon="pin"
                title="Message pinned"
                description="Pinned to #design-review."
              />
              <Toast
                tone="success"
                icon="copy"
                title="Link copied"
                description="Anyone in Design team can open it."
              />
            </div>
          </div>
        </div>
      </Specimen>

      <Specimen
        label="tooltip"
        caption="Quiet by default, shown on hover and keyboard focus. Wrap icon buttons, badges or any standalone trigger."
      >
        <div class="flex flex-wrap items-center gap-2">
          <Tooltip
            content="Copy message link"
            side="top"
            class="max-sm:[&>[role=tooltip]]:left-0 max-sm:[&>[role=tooltip]]:translate-x-0"
          >
            <IconButton label="Copy message link">
              <Icon name="copy" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content="Pin to channel" side="top">
            <IconButton label="Pin to channel">
              <Icon name="pin" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content="Edit message" side="top">
            <IconButton label="Edit message">
              <Icon name="edit" size={17} />
            </IconButton>
          </Tooltip>
          <Tooltip content="Delete message" side="top">
            <IconButton label="Delete message" variant="danger">
              <Icon name="trash-2" size={17} />
            </IconButton>
          </Tooltip>
          <span class="mx-1 h-5 w-px bg-[var(--border-subtle)]" aria-hidden="true" />
          <Tooltip
            content="Away · back at 15:00"
            class="max-sm:[&>[role=tooltip]]:left-auto max-sm:[&>[role=tooltip]]:right-0 max-sm:[&>[role=tooltip]]:translate-x-0"
          >
            <span tabIndex={0} class={focusableBadge}>
              <Badge tone="warning" dot>
                Away
              </Badge>
            </span>
          </Tooltip>
          <Tooltip
            content="Connected via web socket"
            class="max-sm:[&>[role=tooltip]]:left-auto max-sm:[&>[role=tooltip]]:right-0 max-sm:[&>[role=tooltip]]:translate-x-0"
          >
            <span tabIndex={0} class={focusableBadge}>
              <Badge tone="success" dot>
                Live
              </Badge>
            </span>
          </Tooltip>
        </div>
      </Specimen>

      <ToastStack>
        {toasts.value.map((toast) => (
          <Toast
            key={toast.id}
            tone={toast.tone}
            icon={toast.icon}
            title={toast.title}
            description={toast.description}
            dismissible
            onDismiss$={() => dismissToast(toast.id)}
          />
        ))}
      </ToastStack>
    </LabSection>
  );
});
