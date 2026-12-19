/* eslint-env serviceworker */
/* global self */

const DEFAULT_TITLE = "Triathlon";

const DEFAULT_BODY = "You have new activity in your inbox.";

const DEFAULT_URL = "/";

const ICON_URL = "/icon-192.png";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = null;

  if (event.data !== null) {
    try {
      payload = event.data.json();
    } catch {
      payload = null;
    }

    if (payload === null || payload === undefined) {
      let fallbackText = "";

      try {
        fallbackText = event.data.text();
      } catch {
        fallbackText = "";
      }

      payload = { body: fallbackText };
    }
  }

  const titleValue =
    payload !== null && payload !== undefined && payload.title !== undefined
      ? String(payload.title)
      : "";

  const bodyValue =
    payload !== null && payload !== undefined && payload.body !== undefined
      ? String(payload.body)
      : "";

  const urlValue =
    payload !== null && payload !== undefined && payload.url !== undefined
      ? String(payload.url)
      : "";

  const title = titleValue.length > 0 ? titleValue : DEFAULT_TITLE;
  const body = bodyValue.length > 0 ? bodyValue : DEFAULT_BODY;
  const url = urlValue.length > 0 ? urlValue : DEFAULT_URL;

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: ICON_URL,
      badge: ICON_URL,
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const rawUrl =
    event.notification.data !== null &&
    event.notification.data !== undefined &&
    event.notification.data.url !== undefined
      ? String(event.notification.data.url)
      : DEFAULT_URL;

  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        const clientUrl = new URL(client.url);

        if (clientUrl.origin === self.location.origin) {
          await client.focus();

          if ("navigate" in client) {
            await client.navigate(targetUrl);
          }

          return;
        }
      }

      await self.clients.openWindow(targetUrl);
    })(),
  );
});
