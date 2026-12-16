"use client";

import { useEffect, useState } from "react";
import { Bell } from "lucide-react";

type BadgeNavigator = Navigator & {
  setAppBadge?: (count: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

function supported() {
  return typeof window !== "undefined" && window.isSecureContext &&
    "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export async function updateDesktopBadge(count: number) {
  const agent = navigator as BadgeNavigator;
  try {
    if (count > 0) await agent.setAppBadge?.(count);
    else await agent.clearAppBadge?.();
  } catch { /* App is not installed, or the OS has turned off badges. */ }
}

async function desktopRequest(data: object, timeout = 5000) {
  const response = await fetch("/api/chat/desktop", {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(timeout),
    headers: { "Content-Type": "application/json", "X-MTB25-Desktop": "1" },
    body: JSON.stringify(data),
  });
  const result = await response.json() as { enabled?: boolean; error?: string };
  if (!response.ok) throw new Error(result.error ?? "Could not update desktop notifications.");
  return result;
}

async function removeSubscription(registration: ServiceWorkerRegistration, timeout?: number) {
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    // Remove the server registration before invalidating the local browser
    // endpoint. A browser-side unsubscribe still protects offline sign-outs.
    try { await desktopRequest({ action: "unsubscribe", endpoint: subscription.endpoint }, timeout); }
    finally { await subscription.unsubscribe(); }
  }
  for (const notification of await registration.getNotifications({ tag: "mtb25-chat" })) notification.close();
}

export async function disconnectDesktopOnSignOut() {
  try {
    if (supported()) {
      const registration = await navigator.serviceWorker.getRegistration("/chat");
      if (registration) await removeSubscription(registration, 2200);
    }
  } catch { /* A stale endpoint is pruned the next time it cannot receive a push. */ }
  finally { await updateDesktopBadge(0); }
}

function applicationKey(value: string) {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function sameKey(first: ArrayBuffer | null, second: Uint8Array) {
  return !!first && first.byteLength === second.byteLength && new Uint8Array(first).every((byte, i) => byte === second[i]);
}

export function DesktopChatControls({ unread, refresh }: { unread: number; refresh: () => void }) {
  const [open, setOpen] = useState(false);
  const [capable, setCapable] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [registration, setRegistration] = useState<ServiceWorkerRegistration | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState("");
  useEffect(() => {
    if (!supported()) return;
    let live = true;
    const controller = new AbortController();
    function onWorkerMessage(event: MessageEvent) {
      if (event.data?.type === "mtb25-chat-refresh") refresh();
    }
    void (async () => {
      try {
        const [reg, response] = await Promise.all([
          navigator.serviceWorker.register("/chat-worker.js", { scope: "/" }),
          fetch("/api/chat/desktop", { cache: "no-store", signal: controller.signal }),
        ]);
        if (!response.ok || !live) return;
        const config = await response.json() as { publicKey: string | null };
        if (!live) return;
        setPublicKey(config.publicKey);
        setRegistration(reg);
        setCapable(true);
        const existing = await reg.pushManager.getSubscription();
        if (existing && Notification.permission === "granted" && live) {
          const state = await desktopRequest({ action: "check", endpoint: existing.endpoint });
          if (live) setEnabled(state.enabled === true);
        }
      } catch {
        if (live) setHint("Desktop controls could not connect. Reload Chat to try again.");
      }
    })();
    navigator.serviceWorker.addEventListener("message", onWorkerMessage);
    return () => {
      live = false;
      controller.abort();
      navigator.serviceWorker.removeEventListener("message", onWorkerMessage);
    };
  }, [refresh]);

  useEffect(() => {
    if (unread === 0 && registration) {
      void registration.getNotifications({ tag: "mtb25-chat" })
        .then((items) => items.forEach((notification) => notification.close())).catch(() => {});
    }
    void updateDesktopBadge(unread);
  }, [unread, registration]);

  async function toggle() {
    if (busy || !registration) return;
    setBusy(true);
    setHint("");
    try {
      if (enabled) {
        try { await removeSubscription(registration); }
        finally { setEnabled(false); }
        return;
      }
      if (!publicKey) return;
      // Ask synchronously from the click so the browser sees user intent.
      if (await Notification.requestPermission() !== "granted") {
        setHint("Allow notifications in this site’s browser settings to turn on alerts.");
        return;
      }
      const active = await navigator.serviceWorker.ready;
      const key = applicationKey(publicKey);
      let subscription = await active.pushManager.getSubscription();
      if (subscription && !sameKey(subscription.options.applicationServerKey, key)) {
        await removeSubscription(active);
        subscription = null;
      }
      const created = !subscription;
      subscription ??= await active.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      try {
        const { endpoint, keys } = subscription.toJSON();
        await desktopRequest({ action: "subscribe", endpoint, keys });
        setEnabled(true);
      } catch (error) {
        if (created) await subscription.unsubscribe().catch(() => false);
        throw error;
      }
    } catch (error) {
      setHint(error instanceof Error ? error.message : "Could not update desktop notifications.");
    } finally { setBusy(false); }
  }

  return <div className="relative shrink-0">
    <button type="button" aria-expanded={open} aria-label="Desktop alerts" onClick={() => setOpen(!open)}
      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
      <Bell className="size-3.5" aria-hidden="true" /><span>Desktop alerts</span>
    </button>
    {open && <section aria-label="Desktop alerts settings" className="absolute top-full right-0 z-30 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-md">
      <p className="font-semibold text-slate-950">Install Interview Manager</p>
      <p className="mt-1">In Edge or Chrome, use the install icon in the address bar or look for the install option in the browser menu. Pin the app to your Windows taskbar to see unread counts.</p>
      <p className="mt-2">Alerts never show sender names or message text.</p>
      {!capable && <p className="mt-2 text-slate-600">Use a supported browser and a secure connection for desktop notifications.</p>}
      {capable && !publicKey && <p className="mt-2 text-slate-600">Desktop notifications aren’t configured yet.</p>}
      {capable && (publicKey || enabled) && <button type="button" disabled={busy}
        onClick={() => void toggle()} className="mt-3 rounded-lg bg-sky-700 px-3 py-1.5 font-semibold text-white disabled:opacity-50">
        {busy ? "Working…" : enabled ? "Turn off notifications" : "Enable notifications"}
      </button>}
      {hint && <p role="status" className="mt-2 text-slate-700">{hint}</p>}
    </section>}
  </div>;
}
