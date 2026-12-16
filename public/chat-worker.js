/* This worker never caches the app, pages, API responses, or chat messages. */
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

async function badge(count) {
  try {
    if (count > 0) await self.navigator.setAppBadge?.(count);
    else await self.navigator.clearAppBadge?.();
  } catch { /* The browser or taskbar can disable app badges. */ }
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    let push;
    try { push = event.data?.json(); } catch { return; }
    if (push?.type !== "chat" || !/^[a-zA-Z0-9_-]{1,128}$/.test(push.registrationId ?? "")) return;
    const subscription = await self.registration.pushManager.getSubscription();
    if (!subscription) { await badge(0); return; }
    try {
      // Only a valid sign-in on this device can read/update the count. The
      // payload itself contains neither a count nor any conversation details.
      const response = await fetch("/api/chat/desktop", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
        headers: { "Content-Type": "application/json", "X-MTB25-Desktop": "1" },
        body: JSON.stringify({ action: "state", endpoint: subscription.endpoint, registrationId: push.registrationId }),
      });
      if ([401, 403].includes(response.status)) { await badge(0); return; }
      if (!response.ok) return;
      const { unread } = await response.json();
      if (!Number.isSafeInteger(unread) || unread < 0) return;
      await badge(unread);
      if (unread === 0) return;
      await self.registration.showNotification("Interview Manager", {
        body: "New chat message. Open the app to read it.",
        icon: "/chat-app/icon-192.png",
        badge: "/chat-app/icon-192.png",
        tag: "mtb25-chat",
        renotify: false,
      });
    } catch { /* A temporary network error must not show unverified data. */ }
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL("/chat", self.location.origin).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const windowClient = windows.find((client) => new URL(client.url).pathname === "/chat") ??
      windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (!windowClient) { await self.clients.openWindow(target); return; }
    try {
      if (new URL(windowClient.url).pathname !== "/chat") {
        const navigated = await windowClient.navigate(target);
        if (!navigated) { await self.clients.openWindow(target); return; }
        await navigated.focus();
      } else {
        windowClient.postMessage({ type: "mtb25-chat-refresh" });
        await windowClient.focus();
      }
    } catch {
      await self.clients.openWindow(target);
    }
  })());
});
