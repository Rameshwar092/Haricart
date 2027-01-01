// Shows HariCartX push notifications, also when the website or app is closed.
// It does not cache pages, so it never serves an old version of the site.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

self.addEventListener("push", event => {
  let data = {};
  try {
    data = event.data?.json()?.data ?? {};
  } catch {
    return;
  }
  if (!data.title) return;
  event.waitUntil(self.registration.showNotification(data.title, {
    body: data.body,
    icon: "/brand/icon-192.png",
    badge: "/brand/favicon-48.png",
    // One market notification at a time: "closed" replaces the older "open".
    tag: data.tag || "haricart",
    renotify: true,
    data: { url: data.url || "/" },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(windows => {
    const open = windows.find(client => client.url === url);
    return open ? open.focus() : self.clients.openWindow(url);
  }));
});
