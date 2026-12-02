import { expect, test } from "@playwright/test";

import { installAppShellApiMocks } from "./api-mocks";

test.describe("Mobile reliability and pull-to-refresh", () => {
  test("mobile pull-to-refresh reloads subscriptions and opaque error banner recovers via Retry", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: 360, height: 800 },
      hasTouch: true,
      colorScheme: "dark",
    });
    const page = await context.newPage();

    let podcastsCallCount = 0;
    let refreshAllCalls = 0;

    await installAppShellApiMocks(page);

    await page.route("**/api/auth/session", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          authenticated: true,
          user: { id: 1, username: "qa" },
          setupRequired: false,
        }),
      });
    });

    await page.route("**/api/podcasts", async (route) => {
      podcastsCallCount += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          podcasts: [
            {
              id: 1,
              title: "Test Podcast",
              rssUrl: "https://example.com/feed.xml",
              description: "Desc",
              imageUrl: null,
              lastChecked: null,
              updateTime: null,
            },
          ],
        }),
      });
    });

    await page.route("**/api/podcasts/refresh-all", async (route) => {
      refreshAllCalls += 1;
      await route.fulfill({
        status: 404,
        statusText: "Not Found",
        contentType: "text/html",
        body: "<html><body>Not Found</body></html>",
      });
    });

    await page.route("**/api/episodes", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ episodes: [] }),
      });
    });

    await page.route("**/api/playlist", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [] }),
      });
    });

    await page.route("**/api/jobs/status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          scheduler: {
            state: "idle",
            lastRunAt: "2026-11-26T04:40:00Z",
            lastSuccessAt: "2026-11-26T04:40:00Z",
          },
        }),
      });
    });

    await page.goto("/subscriptions");
    await expect(page.getByText("All caught up")).toBeVisible();
    const initialCalls = podcastsCallCount;

    // Simulate touch pull-to-refresh on empty state
    await page.evaluate(() => {
      const ptr = document.querySelector('[data-slot="pull-to-refresh"]');
      if (!ptr) throw new Error("Missing pull-to-refresh container");
      const target = ptr.querySelector("section") ?? ptr;
      const makeTouch = (y: number) =>
        new Touch({
          identifier: 1,
          target,
          clientX: 180,
          clientY: y,
          pageX: 180,
          pageY: y,
        });
      target.dispatchEvent(
        new TouchEvent("touchstart", {
          bubbles: true,
          cancelable: true,
          touches: [makeTouch(220)],
          targetTouches: [makeTouch(220)],
          changedTouches: [makeTouch(220)],
        })
      );
      ptr.dispatchEvent(
        new TouchEvent("touchmove", {
          bubbles: true,
          cancelable: true,
          touches: [makeTouch(300)],
          targetTouches: [makeTouch(300)],
          changedTouches: [makeTouch(300)],
        })
      );
      ptr.dispatchEvent(
        new TouchEvent("touchmove", {
          bubbles: true,
          cancelable: true,
          touches: [makeTouch(420)],
          targetTouches: [makeTouch(420)],
          changedTouches: [makeTouch(420)],
        })
      );
      ptr.dispatchEvent(
        new TouchEvent("touchend", {
          bubbles: true,
          cancelable: true,
          touches: [],
          targetTouches: [],
          changedTouches: [makeTouch(420)],
        })
      );
    });

    await expect
      .poll(() => podcastsCallCount, { timeout: 5000 })
      .toBeGreaterThan(initialCalls);

    // Trigger refresh-all to verify 404 diagnostic message and opaque banner
    await page.getByRole("button", { name: "Refresh all" }).click();
    await expect.poll(() => refreshAllCalls, { timeout: 5000 }).toBe(1);

    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).toContainText(
      "404 Not Found (/api/podcasts/refresh-all)"
    );

    const bgColor = await alert.evaluate(
      (el) => getComputedStyle(el).backgroundColor
    );
    expect(bgColor).not.toBe("rgba(0, 0, 0, 0)");

    await page.screenshot({
      path: testInfo.outputPath("mobile-subscriptions-error-banner.png"),
    });

    const beforeRetryCalls = podcastsCallCount;
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(alert).toBeHidden();
    await expect
      .poll(() => podcastsCallCount, { timeout: 5000 })
      .toBeGreaterThan(beforeRetryCalls);

    await context.close();
  });

  test("desktop settings shows app build and Reload app control", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    await installAppShellApiMocks(page);

    await page.route("**/api/auth/session", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          authenticated: true,
          user: { id: 1, username: "qa" },
          setupRequired: false,
        }),
      });
    });

    await page.route("**/api/proxy/status", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          proxy: {
            proxyEnabled: false,
            proxyConfigured: true,
            status: "off",
            externalIp: null,
            country: null,
            error: null,
          },
        }),
      });
    });

    await page.goto("/settings");
    await expect(page.getByText("Current app build: test-build")).toBeVisible();
    const reloadButton = page.getByRole("button", { name: "Reload app" });
    await expect(reloadButton).toBeVisible();
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
    const swCount = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return 0;
      const regs = await navigator.serviceWorker.getRegistrations();
      return regs.length;
    });
    expect(swCount).toBe(0);

    const swResponse = await page.request.get("/sw.js");
    expect(swResponse.status()).toBe(200);
    expect(await swResponse.text()).toContain("self.registration.unregister()");

    await page.screenshot({
      path: testInfo.outputPath("desktop-settings-reload.png"),
    });

    await page.evaluate(() => {
      (window as unknown as { __beforeManualReload?: boolean }).__beforeManualReload =
        true;
    });
    const reloaded = page.waitForEvent("framenavigated", {
      predicate: (frame) =>
        frame === page.mainFrame() && frame.url().endsWith("/settings"),
    });
    await reloadButton.click();
    await reloaded;
    await expect(page.getByText("Current app build: test-build")).toBeVisible();
    const markerAfterReload = await page.evaluate(
      () => (window as unknown as { __beforeManualReload?: boolean }).__beforeManualReload
    );
    expect(markerAfterReload).toBeUndefined();

    await context.close();
  });

  test("cleans up only mpod legacy caches and SW while preserving other origin apps", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();

    await installAppShellApiMocks(page);
    await context.route("**/api/auth/session", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          authenticated: false,
          user: null,
          setupRequired: false,
        }),
      });
    });
    await context.route("**/other-app/sw.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: "self.addEventListener('install', () => self.skipWaiting());",
      });
    });
    await context.route("**/other-app/", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html><body>Other App</body></html>",
      });
    });

    await page.goto("/other-app/");
    await page.evaluate(async () => {
      const origin = window.location.origin;
      await navigator.serviceWorker.register("/other-app/sw.js", {
        scope: "/other-app/",
      });
      await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      if ("caches" in window) {
        const mpodWorkbox = await window.caches.open(
          `workbox-precache-v2-${origin}/`
        );
        await mpodWorkbox.put(new Request("/legacy.js"), new Response("old"));
        const apiCache = await window.caches.open("api-session-cache");
        await apiCache.put(
          new Request("/api/auth/session"),
          new Response("{}")
        );
        const foreignWorkbox = await window.caches.open(
          `workbox-precache-v2-${origin}/other-app/`
        );
        await foreignWorkbox.put(
          new Request("/other-app/app.js"),
          new Response("foreign")
        );
      }
    });

    await page.goto("/login");
    await expect(page.getByLabel("Username")).toBeVisible();

    await expect
      .poll(async () => {
        return page.evaluate(async () => {
          const origin = window.location.origin;
          const regs = await navigator.serviceWorker.getRegistrations();
          const cacheKeys =
            "caches" in window ? await window.caches.keys() : [];
          return {
            scopes: regs.map((r) => r.scope),
            cacheKeys,
            expectedForeignScope: `${origin}/other-app/`,
            expectedForeignCache: `workbox-precache-v2-${origin}/other-app/`,
          };
        });
      })
      .toEqual({
        scopes: [expect.stringMatching(/\/other-app\/$/)],
        cacheKeys: [expect.stringMatching(/\/other-app\/$/)],
        expectedForeignScope: expect.any(String),
        expectedForeignCache: expect.any(String),
      });

    await context.close();
  });

  test("cleanup sw.js defers activation while audio plays, preserves other origin tabs, and tears down on pause", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const mpodPage = await context.newPage();
    const otherPage = await context.newPage();

    let serveLegacySw = true;
    let otherPageNavigations = 0;

    await context.route("**/legacy-pwa-shell", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html><body>Legacy PWA shell</body></html>",
      });
    });

    await context.route("**/other-app/", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<!doctype html><html><body>Other App</body></html>",
      });
    });

    await context.route("**/other-app/sw.js", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/javascript",
        body: `
          self.addEventListener("install", () => self.skipWaiting());
          self.addEventListener("activate", (event) => {
            event.waitUntil(self.clients.claim());
          });
        `,
      });
    });

    await context.route(
      (url) => url.pathname === "/sw.js",
      async (route) => {
        if (serveLegacySw) {
          // Simulates legacy Workbox registerType: "prompt" SW (only skipWaiting on SKIP_WAITING message).
          await route.fulfill({
            status: 200,
            contentType: "application/javascript",
            headers: { "Service-Worker-Allowed": "/" },
            body: `
              self.addEventListener("message", (event) => {
                if (event.data && event.data.type === "SKIP_WAITING") {
                  self.skipWaiting();
                }
              });
              self.addEventListener("activate", (event) => {
                event.waitUntil(self.clients.claim());
              });
            `,
          });
          return;
        }
        await route.fallback();
      }
    );

    // Open an independent app on the same origin in another tab.
    await otherPage.goto("/other-app/");
    await otherPage.evaluate(async () => {
      const origin = window.location.origin;
      const controllerReady = navigator.serviceWorker.controller
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            navigator.serviceWorker.addEventListener(
              "controllerchange",
              () => resolve(),
              { once: true }
            );
          });
      await navigator.serviceWorker.register("/other-app/sw.js", {
        scope: "/other-app/",
      });
      await controllerReady;
      if ("caches" in window) {
        const foreignWorkbox = await window.caches.open(
          `workbox-precache-v2-${origin}/other-app/`
        );
        await foreignWorkbox.put(
          new Request("/other-app/app.js"),
          new Response("foreign")
        );
      }
    });
    otherPage.on("framenavigated", () => {
      otherPageNavigations += 1;
    });

    // Open legacy mpod PWA shell and register legacy SW + seed mpod caches.
    await mpodPage.goto("/legacy-pwa-shell");
    await mpodPage.evaluate(async () => {
      const origin = window.location.origin;
      const controllerReady = navigator.serviceWorker.controller
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            navigator.serviceWorker.addEventListener(
              "controllerchange",
              () => resolve(),
              { once: true }
            );
          });
      const reg = await navigator.serviceWorker.register("/sw.js", {
        scope: "/",
      });
      await controllerReady;
      if ("caches" in window) {
        const workboxCache = await window.caches.open(
          `workbox-precache-v2-${origin}/`
        );
        await workboxCache.put(
          new Request("/legacy.js"),
          new Response("legacy")
        );
        const apiCache = await window.caches.open("api-session-cache");
        await apiCache.put(
          new Request("/api/auth/session"),
          new Response("{}")
        );
      }
      return Boolean(reg.active);
    });

    // Start real <audio> playback on the mpod page.
    await mpodPage.evaluate(async () => {
      // Build a minimal 1-second 8kHz mono PCM WAV in memory so audio genuinely plays.
      const sampleRate = 8000;
      const numSamples = sampleRate;
      const buffer = new ArrayBuffer(44 + numSamples);
      const view = new DataView(buffer);
      const writeStr = (offset: number, str: string) => {
        for (let i = 0; i < str.length; i++) {
          view.setUint8(offset + i, str.charCodeAt(i));
        }
      };
      writeStr(0, "RIFF");
      view.setUint32(4, 36 + numSamples, true);
      writeStr(8, "WAVE");
      writeStr(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, sampleRate, true);
      view.setUint16(32, 1, true);
      view.setUint16(34, 8, true);
      writeStr(36, "data");
      view.setUint32(40, numSamples, true);
      const bytes = new Uint8Array(buffer, 44);
      bytes.fill(128);

      const blob = new Blob([buffer], { type: "audio/wav" });
      const audio = new Audio(URL.createObjectURL(blob));
      audio.loop = true;
      (window as unknown as { __testAudio: HTMLAudioElement }).__testAudio =
        audio;
      await audio.play();
    });

    // Switch /sw.js to the real cleanup script and trigger an update check while playing.
    serveLegacySw = false;
    let mpodNavigatedCount = 0;
    mpodPage.on("framenavigated", () => {
      mpodNavigatedCount += 1;
    });

    const waitingPresent = await mpodPage.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      if (!reg) {
        throw new Error("Expected legacy mpod SW registration");
      }
      await reg.update();
      // Wait until the new cleanup worker reaches "installed" (waiting) state.
      const worker = reg.installing ?? reg.waiting;
      if (worker && worker.state !== "installed") {
        await new Promise<void>((resolve) => {
          worker.addEventListener("statechange", () => {
            if (worker.state === "installed") resolve();
          });
        });
      }
      return Boolean(reg.waiting);
    });
    expect(waitingPresent).toBe(true);

    // Confirm audio keeps playing uninterrupted and neither page reloaded while waiting.
    await mpodPage.waitForTimeout(250);
    const audioWhileWaiting = await mpodPage.evaluate(() => {
      const audio = (
        window as unknown as { __testAudio: HTMLAudioElement }
      ).__testAudio;
      return {
        paused: audio.paused,
        currentTime: audio.currentTime,
      };
    });
    expect(audioWhileWaiting.paused).toBe(false);
    expect(audioWhileWaiting.currentTime).toBeGreaterThan(0);
    expect(mpodNavigatedCount).toBe(0);
    expect(otherPageNavigations).toBe(0);

    // Now pause audio and post SKIP_WAITING (as legacy pwa-update did on pause).
    const mpodNavigated = mpodPage.waitForEvent("framenavigated", {
      predicate: (frame) =>
        frame === mpodPage.mainFrame() &&
        frame.url().endsWith("/legacy-pwa-shell"),
    });

    await mpodPage.evaluate(async () => {
      const audio = (
        window as unknown as { __testAudio: HTMLAudioElement }
      ).__testAudio;
      audio.pause();
      const reg = await navigator.serviceWorker.getRegistration("/");
      if (!reg?.waiting) {
        throw new Error("Expected waiting cleanup SW on pause");
      }
      reg.waiting.postMessage({ type: "SKIP_WAITING" });
    });

    await mpodNavigated;

    // Verify mpod SW + caches are gone, while /other-app/ SW + cache + tab remain intact.
    await expect
      .poll(async () => {
        return mpodPage.evaluate(async () => {
          const origin = window.location.origin;
          const regs = await navigator.serviceWorker.getRegistrations();
          const cacheKeys =
            "caches" in window ? await window.caches.keys() : [];
          return {
            scopes: regs.map((r) => r.scope),
            cacheKeys,
            expectedForeignScope: `${origin}/other-app/`,
            expectedForeignCache: `workbox-precache-v2-${origin}/other-app/`,
          };
        });
      })
      .toEqual({
        scopes: [expect.stringMatching(/\/other-app\/$/)],
        cacheKeys: [expect.stringMatching(/\/other-app\/$/)],
        expectedForeignScope: expect.any(String),
        expectedForeignCache: expect.any(String),
      });

    expect(otherPageNavigations).toBe(0);

    await context.close();
  });
});
