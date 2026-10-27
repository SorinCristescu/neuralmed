// The patient portal's service worker (ticket #89): scope /portal/, separate
// from the cabinet app's /sw.js. It shows the portal's content-minimal push
// (the cabinet and the time, never anything clinical) and opens the portal
// where it points; everything else is behind the sign-in.

self.addEventListener("push", (event) => {
  let data = { title: "NeuralMed", body: "Aveți o noutate în portal.", url: "/portal", tag: "neuralmed-portal" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // Non-JSON payload: keep the safe default.
  }
  // Only a portal page opens from a portal push.
  const url = typeof data.url === "string" && data.url.startsWith("/portal") ? data.url : "/portal";
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag || "neuralmed-portal",
      icon: "/assets/android-chrome-192x192.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/portal";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const win of wins) {
        if (new URL(win.url).pathname.startsWith("/portal") && "navigate" in win) {
          return win.navigate(url).then((w) => (w ? w.focus() : clients.openWindow(url)));
        }
      }
      return clients.openWindow(url);
    }),
  );
});
