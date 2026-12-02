export const LEGACY_API_CACHE_NAMES = [
  "api-session-cache",
  "api-playback-cache",
  "api-data-cache",
];

function isMpodServiceWorkerRegistration(
  reg: ServiceWorkerRegistration,
  origin: string
): boolean {
  const scriptUrls = [
    reg.active?.scriptURL,
    reg.waiting?.scriptURL,
    reg.installing?.scriptURL,
  ].filter((url): url is string => Boolean(url));

  if (scriptUrls.length > 0) {
    return scriptUrls.some((url) => {
      try {
        const parsed = new URL(url, origin || undefined);
        return (
          (!origin || parsed.origin === origin) &&
          parsed.pathname === "/sw.js"
        );
      } catch {
        return false;
      }
    });
  }

  if (origin && reg.scope) {
    return reg.scope === `${origin}/`;
  }

  return false;
}

function isMpodCacheName(name: string, origin: string): boolean {
  if (LEGACY_API_CACHE_NAMES.includes(name)) {
    return true;
  }
  if (!name.startsWith("workbox-precache-")) {
    return false;
  }
  return origin ? name.endsWith(`-${origin}/`) : false;
}

/**
 * Unregisters mpod's own leftover service workers and deletes mpod's legacy PWA/Workbox caches.
 */
export async function cleanupLegacyPwa(options?: {
  cacheStorage?: CacheStorage;
  serviceWorker?: ServiceWorkerContainer;
  origin?: string;
}): Promise<{ unregisteredCount: number; deletedCaches: string[] }> {
  let unregisteredCount = 0;
  const deletedCaches: string[] = [];
  const origin =
    options?.origin ??
    (typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "");

  const sw =
    options?.serviceWorker ??
    (typeof navigator !== "undefined" && "serviceWorker" in navigator
      ? navigator.serviceWorker
      : undefined);

  if (sw && typeof sw.getRegistrations === "function") {
    try {
      const registrations = await sw.getRegistrations();
      const mpodRegistrations = registrations.filter((reg) =>
        isMpodServiceWorkerRegistration(reg, origin)
      );
      const results = await Promise.all(
        mpodRegistrations.map((reg) => reg.unregister().catch(() => false))
      );
      unregisteredCount = results.filter(Boolean).length;
    } catch (error) {
      console.warn("Failed to unregister legacy service workers", error);
    }
  }

  const storage =
    options?.cacheStorage ??
    (typeof window !== "undefined" && "caches" in window
      ? window.caches
      : undefined);

  if (storage) {
    try {
      const keys = await storage.keys();
      await Promise.all(
        keys.map(async (key) => {
          if (isMpodCacheName(key, origin)) {
            const success = await storage.delete(key);
            if (success) {
              deletedCaches.push(key);
            }
          }
        })
      );
    } catch (error) {
      console.warn("Failed to cleanup legacy caches", error);
    }
  }

  return { unregisteredCount, deletedCaches };
}
