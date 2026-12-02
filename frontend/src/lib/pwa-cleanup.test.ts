import { afterEach, describe, expect, it, vi } from "vitest";

import { cleanupLegacyPwa, LEGACY_API_CACHE_NAMES } from "./pwa-cleanup";

describe("cleanupLegacyPwa", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("unregisters only mpod service workers and deletes only mpod caches on the origin", async () => {
    const origin = "https://example.com";
    const unregisterMpodRoot = vi.fn().mockResolvedValue(true);
    const unregisterMpodFailed = vi.fn().mockResolvedValue(false);
    const unregisterForeignApp = vi.fn().mockResolvedValue(true);

    const mockSw = {
      getRegistrations: vi.fn().mockResolvedValue([
        {
          scope: `${origin}/`,
          active: { scriptURL: `${origin}/sw.js` },
          unregister: unregisterMpodRoot,
        },
        {
          scope: `${origin}/`,
          waiting: { scriptURL: `${origin}/sw.js` },
          unregister: unregisterMpodFailed,
        },
        {
          scope: `${origin}/other-app/`,
          active: { scriptURL: `${origin}/other-app/sw.js` },
          unregister: unregisterForeignApp,
        },
      ]),
    } as unknown as ServiceWorkerContainer;

    const mockStorage = {
      keys: vi.fn().mockResolvedValue([
        ...LEGACY_API_CACHE_NAMES,
        `workbox-precache-v2-${origin}/`,
        `workbox-precache-v2-${origin}/other-app/`,
        "workbox-runtime-other-app",
        "custom-unrelated-cache",
      ]),
      delete: vi.fn().mockResolvedValue(true),
    } as unknown as CacheStorage;

    const result = await cleanupLegacyPwa({
      serviceWorker: mockSw,
      cacheStorage: mockStorage,
      origin,
    });

    expect(unregisterMpodRoot).toHaveBeenCalledTimes(1);
    expect(unregisterMpodFailed).toHaveBeenCalledTimes(1);
    expect(unregisterForeignApp).not.toHaveBeenCalled();
    expect(result.unregisteredCount).toBe(1);
    expect(result.deletedCaches).toEqual([
      ...LEGACY_API_CACHE_NAMES,
      `workbox-precache-v2-${origin}/`,
    ]);
    expect(mockStorage.delete).not.toHaveBeenCalledWith(
      `workbox-precache-v2-${origin}/other-app/`
    );
    expect(mockStorage.delete).not.toHaveBeenCalledWith(
      "workbox-runtime-other-app"
    );
    expect(mockStorage.delete).not.toHaveBeenCalledWith(
      "custom-unrelated-cache"
    );
  });

  it("handles missing serviceWorker and caches gracefully", async () => {
    const originalCaches = window.caches;
    const originalSw = navigator.serviceWorker;

    try {
      // @ts-expect-error simulating environment without caches
      delete window.caches;
      Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: undefined,
      });

      const result = await cleanupLegacyPwa();
      expect(result).toEqual({ unregisteredCount: 0, deletedCaches: [] });
    } finally {
      Object.defineProperty(window, "caches", {
        configurable: true,
        value: originalCaches,
      });
      Object.defineProperty(navigator, "serviceWorker", {
        configurable: true,
        value: originalSw,
      });
    }
  });

  it("logs warnings instead of throwing when serviceWorker or cacheStorage fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const mockSw = {
      getRegistrations: vi.fn().mockRejectedValue(new Error("SW error")),
    } as unknown as ServiceWorkerContainer;
    const mockStorage = {
      keys: vi.fn().mockRejectedValue(new Error("Cache error")),
      delete: vi.fn(),
    } as unknown as CacheStorage;

    const result = await cleanupLegacyPwa({
      serviceWorker: mockSw,
      cacheStorage: mockStorage,
    });

    expect(result).toEqual({ unregisteredCount: 0, deletedCaches: [] });
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });
});
