// Web Push service worker (TASK-063). Shows content-minimal notifications
// ("you have a new alert") and focuses/opens the notification center on click.
// The payload never carries clinical detail — that lives in-app, after auth.

self.addEventListener("push", (event) => {
  let data = { title: "NeuralMed", body: "Aveți o alertă nouă.", url: "/notifications" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // Non-JSON payload — keep the safe default.
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: "neuralmed-alert",
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/notifications";
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const win of wins) {
        if (win.url.includes(url) && "focus" in win) return win.focus();
      }
      return clients.openWindow(url);
    }),
  );
});
