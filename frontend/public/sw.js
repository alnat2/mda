// Self-unregistering cleanup Service Worker to tear down legacy mpod PWA registrations and caches.
const LEGACY_API_CACHE_NAMES = [
  "api-session-cache",
  "api-playback-cache",
  "api-data-cache",
];

let skipWaitingRequested = false;

function isMpodCacheName(name) {
  if (LEGACY_API_CACHE_NAMES.includes(name)) {
    return true;
  }
  if (!name.startsWith("workbox-precache-")) {
    return false;
  }
  const scope = self.registration && self.registration.scope;
  return Boolean(scope && name.endsWith("-" + scope));
}

// Defer activation until a legacy client posts SKIP_WAITING when audio is not playing
// so active playback is never interrupted mid-stream.
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    skipWaitingRequested = true;
    self.skipWaiting();
  }
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        if (self.caches) {
          const keys = await self.caches.keys();
          await Promise.all(
            keys.map((key) =>
              isMpodCacheName(key)
                ? self.caches.delete(key)
                : Promise.resolve(false)
            )
          );
        }
      } catch {
        // Ignore cache cleanup failures during SW teardown.
      }

      let controlledClients = [];
      if (skipWaitingRequested) {
        try {
          controlledClients = await self.clients.matchAll({
            type: "window",
            includeUncontrolled: false,
          });
        } catch {
          controlledClients = [];
        }
      }

      try {
        await self.registration.unregister();
      } catch {
        // Ignore unregister failures.
      }

      if (skipWaitingRequested && controlledClients.length > 0) {
        await Promise.all(
          controlledClients.map((client) =>
            "navigate" in client && client.url
              ? client.navigate(client.url).catch(() => undefined)
              : Promise.resolve(undefined)
          )
        );
      }
    })()
  );
});
