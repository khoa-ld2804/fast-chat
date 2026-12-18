/* Browser notification + message chime helpers for the local mock settings.
 * No network; everything runs only in the browser after a user gesture. */

export type DesktopPermission = NotificationPermission | "unsupported";

export function getDesktopPermission(): DesktopPermission {
  if (typeof window === "undefined" || typeof Notification === "undefined") {
    return "unsupported";
  }
  return Notification.permission;
}

export async function requestDesktopPermission(): Promise<DesktopPermission> {
  const current = getDesktopPermission();
  if (current === "unsupported" || current !== "default") return current;
  try {
    return await Notification.requestPermission();
  } catch {
    return getDesktopPermission();
  }
}

export function showDesktopNotification(title: string, body: string): boolean {
  if (getDesktopPermission() !== "granted") return false;
  try {
    const notice = new Notification(title, {
      body,
      icon: "/icons/icon-192.png",
      tag: "fast-chat-test",
    });
    notice.onclick = () => {
      try {
        window.focus();
        notice.close();
      } catch {
        /* ignore */
      }
    };
    return true;
  } catch {
    return false;
  }
}

/** Short, quiet two-note chime via Web Audio; no asset download. */
export function playMessageChime(): boolean {
  if (typeof window === "undefined") return false;
  const AudioCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return false;
  try {
    const context = new AudioCtor();
    const now = context.currentTime;
    const master = context.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
    master.connect(context.destination);
    [660, 880].forEach((frequency, index) => {
      const osc = context.createOscillator();
      const gain = context.createGain();
      const start = now + index * 0.11;
      osc.type = "sine";
      osc.frequency.setValueAtTime(frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.8, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
      osc.connect(gain).connect(master);
      osc.start(start);
      osc.stop(start + 0.18);
    });
    window.setTimeout(() => {
      context.close().catch(() => undefined);
    }, 420);
    return true;
  } catch {
    return false;
  }
}
