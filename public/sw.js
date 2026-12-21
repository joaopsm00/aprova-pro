// Service worker do AprovaPost: só mostra os avisos (push) do link do cliente.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "AprovaPost", {
    body: d.body || "Há conteúdo novo para você ver.",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: d.tag || "aprovapost",
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) { if (c.url.split("?")[0] === url.split("?")[0] && "focus" in c) { c.navigate(url); return c.focus(); } }
    return self.clients.openWindow(url);
  })());
});
