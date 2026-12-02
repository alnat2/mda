import { expect, test } from "@playwright/test";

import { installAppShellApiMocks } from "./api-mocks";

test("keeps playlist order stable when playing and persists drag reorder", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await installAppShellApiMocks(page);

  let queueOrder = [101, 102];
  let playbackQueueCalls = 0;
  let reorderPayload: number[] | null = null;

  await page.addInitScript(() => {
    const play = async function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event("playing"));
      return Promise.resolve();
    };
    const pause = function (this: HTMLMediaElement) {
      this.dispatchEvent(new Event("pause"));
    };

    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value: play,
    });

    Object.defineProperty(HTMLMediaElement.prototype, "pause", {
      configurable: true,
      value: pause,
    });
  });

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
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        podcasts: [
          {
            id: 1,
            title: "Queue Podcast",
            rssUrl: "https://example.com/feed.xml",
            description: null,
            imageUrl: null,
            lastChecked: null,
            updateTime: null,
          },
        ],
      }),
    });
  });

  await page.route("**/api/playlist/reorder", async (route) => {
    const payloadItems = (route.request().postDataJSON() as { items: { id: number; type: string }[] }).items;
    reorderPayload = payloadItems.map((i) => i.id);
    queueOrder = [...reorderPayload];

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true }),
    });
  });

  await page.route("**/api/playlist", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        items: queueOrder.map((episodeId, index) => ({
          episodeId,
          position: index + 1,
          episode: {
            id: episodeId,
            title: episodeId === 101 ? "First queued episode" : "Second queued episode",
            podcastId: 1,
            isListened: false,
            downloaded: false,
          },
        })),
      }),
    });
  });

  await page.route("**/api/playback/queue", async (route) => {
    playbackQueueCalls += 1;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        queue: queueOrder.map((episodeId) => ({
          id: episodeId,
          podcastId: 1,
          podcastTitle: "Queue Podcast",
          podcastImageUrl: null,
          title:
            episodeId === 101
              ? "First queued episode"
              : "Second queued episode",
          description: episodeId === 101 ? "First notes" : "Second notes",
          audioUrl: `https://example.com/audio-${episodeId}.mp3`,
          duration: episodeId === 101 ? 900 : 1200,
          downloaded: false,
          isListened: false,
          publishedAt:
            episodeId === 101
              ? "2026-05-10T10:00:00Z"
              : "2026-05-11T10:00:00Z",
          playback: {
            episodeId,
            positionSeconds: episodeId === 101 ? 12 : 48,
            lastUpdated: "2026-05-22T08:10:00Z",
          },
        })),
        activePlayback: null,
      }),
    });
  });

  await page.route("**/api/episodes/101", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        episode: {
          id: 101,
          podcastId: 1,
          title: "First queued episode",
          description: "First notes",
          audioUrl: "https://example.com/audio-101.mp3",
          duration: 900,
          downloaded: false,
          isListened: false,
          publishedAt: "2026-05-10T10:00:00Z",
        },
      }),
    });
  });

  await page.route("**/api/episodes/102", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        episode: {
          id: 102,
          podcastId: 1,
          title: "Second queued episode",
          description: "Second notes",
          audioUrl: "https://example.com/audio-102.mp3",
          duration: 1200,
          downloaded: false,
          isListened: false,
          publishedAt: "2026-05-11T10:00:00Z",
        },
      }),
    });
  });

  await page.route("**/api/playback/101", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        playback: {
          episodeId: 101,
          positionSeconds: 12,
          lastUpdated: "2026-05-22T08:00:00Z",
        },
      }),
    });
  });

  await page.route("**/api/playback/102", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        playback: {
          episodeId: 102,
          positionSeconds: 48,
          lastUpdated: "2026-05-22T08:10:00Z",
        },
      }),
    });
  });

  await page.route("**/api/playback", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        playback: {
          episodeId: 102,
          positionSeconds: 48,
          lastUpdated: "2026-05-22T08:10:00Z",
        },
      }),
    });
  });

  await page.route("**/api/playback/active", async (route) => {
    const payload = route.request().postDataJSON() as { episodeId: number };
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        activePlayback: {
          episodeId: payload.episodeId,
          lastUpdated: "2026-05-22T08:10:00Z",
        },
      }),
    });
  });

  await page.route("**/api/episodes/*/audio", async (route) => {
    await route.fulfill({
      status: 200,
      headers: {
        "content-type": "audio/mpeg",
      },
      body: "fake-audio",
    });
  });

  await page.goto("/home");

  await expect(page.getByRole("heading", { name: "Now playing" })).toBeVisible();
  await expect(page.getByText("First queued episode").first()).toBeVisible();

  const rowsBefore = await page.locator("[data-episode-row-id]").evaluateAll((nodes) =>
    nodes.map((node) => Number((node as HTMLElement).dataset.episodeRowId))
  );
  expect(rowsBefore).toEqual([101, 102]);

  await page
    .locator('[data-episode-row-id="102"]')
    .locator('button[aria-label="Play"]')
    .first()
    .click();

  await expect(page.locator("section").filter({ hasText: "Second queued episode" }).first()).toBeVisible();

  const rowsAfterPlay = await page.locator("[data-episode-row-id]").evaluateAll((nodes) =>
    nodes.map((node) => Number((node as HTMLElement).dataset.episodeRowId))
  );
  expect(rowsAfterPlay).toEqual([101, 102]);

  const firstRow = page.locator('[data-episode-row-id="101"]');
  const secondRow = page.locator('[data-episode-row-id="102"]');
  await firstRow.dragTo(secondRow);

  await expect
    .poll(() => reorderPayload)
    .toEqual([102, 101]);
  expect(playbackQueueCalls).toBe(1);
});

function silentWav(seconds: number) {
  const sampleRate = 8000;
  const dataSize = sampleRate * seconds * 2;
  const wav = Buffer.alloc(44 + dataSize);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + dataSize, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(dataSize, 40);
  return wav;
}

test("toggles playback with Spacebar on desktop HomeScreen without scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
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

  await page.route("**/api/playback/queue", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        queue: [
          {
            id: 101,
            podcastId: 1,
            podcastTitle: "Queue Podcast",
            podcastImageUrl: null,
            title: "First queued episode",
            description: "First notes",
            showNotes: "First show notes",
            audioUrl: "/api/episodes/101/audio",
            duration: 20,
            downloaded: true,
            isListened: false,
            publishedAt: "2026-05-10T10:00:00Z",
            playback: {
              episodeId: 101,
              positionSeconds: 2,
              lastUpdated: "2026-05-22T08:10:00Z",
            },
          },
        ],
        activePlayback: {
          episodeId: 101,
          lastUpdated: "2026-05-22T08:10:00Z",
        },
      }),
    });
  });

  await page.route("**/api/playback?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        playback: {
          episodeId: 101,
          positionSeconds: 2,
          lastUpdated: "2026-05-22T08:10:00Z",
        },
      }),
    });
  });

  await page.route("**/api/playback", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        playback: {
          episodeId: 101,
          positionSeconds: 2,
          lastUpdated: "2026-05-22T08:10:00Z",
        },
      }),
    });
  });

  await page.route("**/api/playback/active", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        activePlayback: {
          episodeId: 101,
          lastUpdated: "2026-05-22T08:10:00Z",
        },
      }),
    });
  });

  await page.route("**/api/episodes/101/audio", async (route) => {
    const wav = silentWav(20);
    const range = route.request().headers().range;
    const start = Number(range?.match(/bytes=(\d+)-/)?.[1] ?? 0);
    await route.fulfill({
      status: range ? 206 : 200,
      contentType: "audio/wav",
      headers: {
        "Accept-Ranges": "bytes",
        ...(range
          ? { "Content-Range": `bytes ${start}-${wav.length - 1}/${wav.length}` }
          : {}),
      },
      body: wav.subarray(start),
    });
  });

  await page.goto("/home");

  const desktopControls = page.locator('[data-player-controls="desktop"]');
  await expect(desktopControls.getByRole("button", { name: "Play" })).toBeVisible();

  await page.keyboard.press("Space");
  await expect(desktopControls.getByRole("button", { name: "Pause" })).toBeVisible();

  await page.keyboard.press("Space");
  await expect(desktopControls.getByRole("button", { name: "Play" })).toBeVisible();

  // Opening Show notes modal should block Spacebar playback toggling
  await page.getByRole("button", { name: "Show notes" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Space");
  await expect(desktopControls.getByRole("button", { name: "Play" })).toBeVisible();
});
