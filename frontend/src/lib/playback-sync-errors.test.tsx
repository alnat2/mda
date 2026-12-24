import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FakeAudio } from "../test/fake-audio";
import { api, ApiError, type PlaybackQueueEpisode } from "./api";
import {
  PlaybackProvider,
  usePlaybackDispatch,
  usePlaybackState,
} from "./playback-context";
import {
  createTimeoutError,
  isConnectivityError,
  PLAYBACK_SYNC_ERROR_MESSAGE,
  withPlaybackSyncTimeout,
} from "./playback-sync-errors";

const baseQueue: PlaybackQueueEpisode[] = [
  {
    id: 1,
    podcastId: 11,
    title: "Episode 1",
    podcastTitle: "Podcast 1",
    podcastImageUrl: null,
    audioUrl: "https://example.com/1.mp3",
    duration: 1800,
    downloaded: false,
    isListened: false,
    publishedAt: "2026-05-10T10:00:00Z",
    playback: {
      episodeId: 1,
      positionSeconds: 120,
      lastUpdated: "2026-05-22T08:00:00Z",
    },
  },
];

function SyncHarness() {
  const { syncError, playing, loading, currentEpisode, queue } =
    usePlaybackState();
  const {
    playToggle,
    playEpisode,
    seekForward,
    retrySync,
    clearSyncError,
  } = usePlaybackDispatch();

  return (
    <div>
      <div data-testid="loading">{loading ? "yes" : "no"}</div>
      <div data-testid="playing">{playing ? "yes" : "no"}</div>
      <div data-testid="sync-error">{syncError ?? ""}</div>
      <div data-testid="current-title">{currentEpisode?.title ?? ""}</div>
      <div data-testid="queue-size">{queue.length}</div>
      <button type="button" onClick={playToggle}>
        Toggle play
      </button>
      <button type="button" onClick={() => playEpisode(2)}>
        Play second
      </button>
      <button type="button" onClick={seekForward}>
        Forward
      </button>
      <button type="button" onClick={() => void retrySync()}>
        Retry sync
      </button>
      <button type="button" onClick={clearSyncError}>
        Dismiss sync
      </button>
    </div>
  );
}

async function emitAudioReady(audio = FakeAudio.first) {
  await act(async () => {
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    audio.readyState = 4;
    audio.emit("canplay");
  });
}

describe("playback-sync-errors helpers", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("classifies connectivity errors without treating AbortError or ApiError as offline", () => {
    expect(isConnectivityError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isConnectivityError(createTimeoutError())).toBe(true);
    expect(isConnectivityError(new Error("Load failed"))).toBe(true);
    expect(isConnectivityError(new Error("NetworkError when attempting to fetch resource"))).toBe(true);
    expect(isConnectivityError(new Error("connect ECONNREFUSED"))).toBe(true);
    expect(isConnectivityError(new Error("connect ETIMEDOUT"))).toBe(true);

    const abortError = new Error("Aborted");
    abortError.name = "AbortError";
    expect(isConnectivityError(abortError)).toBe(false);
    expect(isConnectivityError(new ApiError("Unauthorized", "UNAUTHORIZED", 401))).toBe(false);
    expect(isConnectivityError(new ApiError("Not found", "NOT_FOUND", 404))).toBe(false);
    expect(isConnectivityError(new ApiError("Server error", "INTERNAL", 500))).toBe(false);
    expect(isConnectivityError(new Error("Unexpected"))).toBe(false);
    expect(isConnectivityError(null)).toBe(false);
  });

  it("rejects with TimeoutError and aborts signal when request exceeds timeout", async () => {
    vi.useFakeTimers();
    let aborted = false;

    const promise = withPlaybackSyncTimeout(
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            aborted = true;
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
      5000
    );

    const assertion = expect(promise).rejects.toMatchObject({
      name: "TimeoutError",
    });

    await vi.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(aborted).toBe(true);
  });

  it("preserves AbortError when caller-provided signal aborts before timeout", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();

    const promise = withPlaybackSyncTimeout(
      (signal) =>
        new Promise<string>((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            const err = new Error("Caller aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
      { timeoutMs: 5000, signal: controller.signal }
    );

    const assertion = expect(promise).rejects.toMatchObject({
      name: "AbortError",
    });

    controller.abort();
    await assertion;
  });

  it("wraps api.playback methods with a 5s TimeoutError and passes AbortSignal to fetch", async () => {
    vi.useFakeTimers();
    const receivedSignals: AbortSignal[] = [];
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      const signal = init?.signal as AbortSignal;
      receivedSignals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        signal.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const calls = [
      api.playback.queue(),
      api.playback.get({ episodeId: 1 }),
      api.playback.setActive(1),
      api.playback.update({ episodeId: 1, positionSeconds: 10 }),
    ];
    const assertions = calls.map((call) =>
      expect(call).rejects.toMatchObject({ name: "TimeoutError" })
    );

    await vi.advanceTimersByTimeAsync(5000);
    await Promise.all(assertions);

    expect(receivedSignals).toHaveLength(4);
    for (const signal of receivedSignals) {
      expect(signal).toBeInstanceOf(AbortSignal);
      expect(signal.aborted).toBe(true);
    }
    vi.unstubAllGlobals();
  });
});

describe("PlaybackProvider syncError behavior", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    FakeAudio.instances = [];
    vi.stubGlobal("Audio", FakeAudio);
    vi.stubGlobal("MediaError", {
      MEDIA_ERR_ABORTED: 1,
      MEDIA_ERR_NETWORK: 2,
      MEDIA_ERR_DECODE: 3,
      MEDIA_ERR_SRC_NOT_SUPPORTED: 4,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "visible",
    });
    vi.spyOn(api.settings, "get").mockResolvedValue({
      settings: {
        dailyRefreshTime: "03:00",
        playbackSpeed: "Speed 1.3x",
        proxyEnabled: false,
        proxyConfigured: false,
        appBuild: "test",
      },
    });
    vi.spyOn(api.playback, "queue").mockResolvedValue({
      queue: baseQueue,
      activePlayback: {
        episodeId: 1,
        lastUpdated: "2026-05-22T08:00:00Z",
      },
    });
    vi.spyOn(api.playback, "get").mockResolvedValue({
      playback: baseQueue[0]!.playback,
    });
    vi.spyOn(api.playback, "setActive").mockResolvedValue({
      activePlayback: {
        episodeId: 1,
        lastUpdated: "2026-05-22T08:00:00Z",
      },
    });
    vi.spyOn(api.playback, "update").mockResolvedValue({
      playback: {
        episodeId: 1,
        positionSeconds: 120,
        lastUpdated: "2026-05-22T08:00:00Z",
      },
      nextEpisodeId: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows syncError immediately when loadQueue fails and clears on subsequent success", async () => {
    const queueSpy = vi.mocked(api.playback.queue);
    queueSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent(
      PLAYBACK_SYNC_ERROR_MESSAGE
    );

    queueSpy.mockResolvedValueOnce({
      queue: baseQueue,
      activePlayback: {
        episodeId: 1,
        lastUpdated: "2026-05-22T08:00:00Z",
      },
    });

    await userEvent.click(screen.getByRole("button", { name: "Retry sync" }));

    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent("");
    });
  });

  it("does not show syncError for 401, 500, or AbortError", async () => {
    const queueSpy = vi.mocked(api.playback.queue);
    const abortError = new Error("Aborted");
    abortError.name = "AbortError";

    for (const error of [
      new ApiError("Unauthorized", "UNAUTHORIZED", 401),
      new ApiError("Internal error", "INTERNAL", 500),
      abortError,
    ]) {
      queueSpy.mockRejectedValueOnce(error);
      const { unmount } = render(
        <PlaybackProvider>
          <SyncHarness />
        </PlaybackProvider>
      );
      await waitFor(() => {
        expect(screen.getByTestId("loading")).toHaveTextContent("no");
      });
      expect(screen.getByTestId("sync-error")).toHaveTextContent("");
      unmount();
    }
  });

  it("coalesces simultaneous foreground probe events while playing and clears on online success", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    let rejectProbe!: (err: unknown) => void;
    queueSpy.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectProbe = reject;
        })
    );
    const callsBefore = queueSpy.mock.calls.length;

    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(
        Object.assign(new Event("pageshow"), { persisted: true })
      );
    });

    // All three events share one in-flight probe.
    expect(queueSpy).toHaveBeenCalledTimes(callsBefore + 1);

    await act(async () => {
      rejectProbe(new TypeError("Failed to fetch"));
    });

    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    queueSpy.mockResolvedValueOnce({
      queue: baseQueue,
      activePlayback: {
        episodeId: 1,
        lastUpdated: "2026-05-22T08:00:00Z",
      },
    });
    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent("");
    });
  });

  it("requires 2 consecutive failures for periodic sync ticks but shows immediately on seek", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const updateSpy = vi.mocked(api.playback.update);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent("");

    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    // Clear and confirm explicit seek fails immediately on 1st error.
    await user.click(screen.getByRole("button", { name: "Dismiss sync" }));
    expect(screen.getByTestId("sync-error")).toHaveTextContent("");

    updateSpy.mockRejectedValueOnce(createTimeoutError());
    await user.click(screen.getByRole("button", { name: "Forward" }));
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });
  });

  it("does not jump audio position when reconnecting after syncError and runs Option B retrySync while playing", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);
    const updateSpy = vi.mocked(api.playback.update);
    const getSpy = vi.mocked(api.playback.get);
    getSpy.mockResolvedValue({
      playback: baseQueue[0]!.playback,
    });

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    const audio = FakeAudio.first;
    audio.currentTime = 130;

    // Trigger syncError via foreground probe failure.
    queueSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    // Pausing and resuming with playToggle must NOT clear syncError when the pause save is pending.
    updateSpy.mockImplementationOnce(() => new Promise(() => {}));
    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    expect(screen.getByTestId("sync-error")).toHaveTextContent(
      PLAYBACK_SYNC_ERROR_MESSAGE
    );

    // Retry while playing (Option B): probe -> commitPlayback -> loadQueue preserving active item.
    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady(audio);
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    // Re-trigger syncError.
    queueSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    const queueWithSecond: PlaybackQueueEpisode[] = [
      ...baseQueue,
      {
        ...baseQueue[0]!,
        id: 2,
        title: "Episode 2",
        audioUrl: "https://example.com/2.mp3",
        playback: null,
      },
    ];
    queueSpy.mockResolvedValue({
      queue: queueWithSecond,
      activePlayback: {
        episodeId: 2,
        lastUpdated: "2026-05-22T09:00:00Z",
      },
    });
    const updatesBefore = updateSpy.mock.calls.length;
    const positionBefore = audio.currentTime;

    await user.click(screen.getByRole("button", { name: "Retry sync" }));

    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent("");
      expect(screen.getByTestId("queue-size")).toHaveTextContent("2");
    });
    expect(updateSpy.mock.calls.length).toBeGreaterThan(updatesBefore);
    expect(screen.getByTestId("current-title")).toHaveTextContent("Episode 1");
    expect(audio.currentTime).toBe(positionBefore);
  });

  it("ignores fallback fetch errors when sendBeacon returns false on visibilitychange hidden", async () => {
    const user = userEvent.setup();
    const updateSpy = vi.mocked(api.playback.update);
    Object.defineProperty(navigator, "sendBeacon", {
      configurable: true,
      value: vi.fn(() => false),
    });

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("pagehide"));
    });

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent("");
  });

  it("runs reconcileFailedCompletion when completion update times out", async () => {
    const user = userEvent.setup();
    const updateSpy = vi.mocked(api.playback.update);
    const episodeGetSpy = vi.spyOn(api.episodes, "get").mockResolvedValue({
      episode: {
        ...baseQueue[0]!,
        isListened: true,
      },
    });

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    updateSpy.mockRejectedValueOnce(createTimeoutError());
    const queueSpy = vi.mocked(api.playback.queue);
    queueSpy.mockRejectedValue(createTimeoutError());
    const audio = FakeAudio.first;
    act(() => {
      audio.currentTime = 1800;
      audio.ended = true;
      audio.emit("ended");
    });

    await waitFor(() => {
      expect(episodeGetSpy).toHaveBeenCalledWith(1);
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });
  });

  it("commits unsaved pause position on Retry while paused and keeps syncError if commit fails", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);
    const updateSpy = vi.mocked(api.playback.update);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    const audio = FakeAudio.first;
    audio.currentTime = 456;

    // Pause while offline: update fails and marks episode dirty.
    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("no");
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    // If Retry probe succeeds but commit fails again, reloadQueue must NOT run and mask the error.
    const queueCallsBeforeFailedRetry = queueSpy.mock.calls.length;
    updateSpy.mockRejectedValueOnce(createTimeoutError());
    await user.click(screen.getByRole("button", { name: "Retry sync" }));
    await waitFor(() => {
      expect(queueSpy).toHaveBeenCalledTimes(queueCallsBeforeFailedRetry + 1);
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent(
      PLAYBACK_SYNC_ERROR_MESSAGE
    );

    // Once commit succeeds, position 456 is sent strictly before queue reloads.
    const callOrder: string[] = [];
    const savedPositions: number[] = [];
    queueSpy.mockImplementationOnce(async () => {
      callOrder.push("probe");
      return {
        queue: baseQueue,
        activePlayback: {
          episodeId: 1,
          lastUpdated: "2026-05-22T08:00:00Z",
        },
      };
    });
    queueSpy.mockImplementationOnce(async () => {
      callOrder.push("reload");
      return {
        queue: baseQueue,
        activePlayback: {
          episodeId: 1,
          lastUpdated: "2026-05-22T08:00:00Z",
        },
      };
    });
    updateSpy.mockImplementationOnce(async (payload) => {
      callOrder.push("update");
      savedPositions.push(payload.positionSeconds);
      return {
        playback: {
          episodeId: 1,
          positionSeconds: payload.positionSeconds,
          lastUpdated: "2026-05-22T09:00:00Z",
        },
        nextEpisodeId: null,
      };
    });
    await user.click(screen.getByRole("button", { name: "Retry sync" }));
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent("");
    });
    expect(savedPositions).toEqual([456]);
    expect(callOrder).toEqual(["probe", "update", "reload"]);
  });

  it("flushes dirty pause position automatically on online reconnect while paused", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);
    const updateSpy = vi.mocked(api.playback.update);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    const audio = FakeAudio.first;
    audio.currentTime = 512;
    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    const callOrder: string[] = [];
    updateSpy.mockImplementationOnce(async (payload) => {
      callOrder.push(`update:${payload.positionSeconds}`);
      return {
        playback: {
          episodeId: 1,
          positionSeconds: payload.positionSeconds,
          lastUpdated: "2026-05-22T09:00:00Z",
        },
        nextEpisodeId: null,
      };
    });
    queueSpy.mockImplementationOnce(async () => {
      callOrder.push("queue");
      return {
        queue: baseQueue,
        activePlayback: {
          episodeId: 1,
          lastUpdated: "2026-05-22T08:00:00Z",
        },
      };
    });

    act(() => {
      window.dispatchEvent(new Event("online"));
    });

    await waitFor(() => {
      expect(callOrder).toEqual(["update:512", "queue"]);
      expect(screen.getByTestId("sync-error")).toHaveTextContent("");
    });
  });

  it("keeps syncError visible when Retry commit fails with ApiError instead of clearing it during probe", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);
    const updateSpy = vi.mocked(api.playback.update);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    queueSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    const queueCallsBefore = queueSpy.mock.calls.length;
    updateSpy.mockRejectedValueOnce(new ApiError("Server error", "INTERNAL", 500));
    await user.click(screen.getByRole("button", { name: "Retry sync" }));

    await waitFor(() => {
      expect(queueSpy).toHaveBeenCalledTimes(queueCallsBefore + 1);
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent(
      PLAYBACK_SYNC_ERROR_MESSAGE
    );
  });

  it("pins activeItemKey during Retry when activePlayback was null and server reordered queue", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);
    const secondEpisode: PlaybackQueueEpisode = {
      ...baseQueue[0]!,
      id: 2,
      title: "Episode 2",
      audioUrl: "https://example.com/2.mp3",
      playback: null,
    };

    queueSpy.mockResolvedValueOnce({
      queue: [...baseQueue, secondEpisode],
      activePlayback: null,
    });

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("queue-size")).toHaveTextContent("2");
      expect(screen.getByTestId("current-title")).toHaveTextContent("Episode 1");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    // Server returns reordered queue with Episode 2 first.
    queueSpy.mockResolvedValue({
      queue: [secondEpisode, ...baseQueue],
      activePlayback: null,
    });

    await user.click(screen.getByRole("button", { name: "Retry sync" }));

    await waitFor(() => {
      expect(screen.getByTestId("queue-size")).toHaveTextContent("2");
    });
    expect(screen.getByTestId("current-title")).toHaveTextContent("Episode 1");
  });

  it("does not mask a failed commitPlayback with loadQueue during Retry while playing", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);
    const updateSpy = vi.mocked(api.playback.update);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    queueSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    const queueCallsBefore = queueSpy.mock.calls.length;
    updateSpy.mockRejectedValueOnce(createTimeoutError());
    await user.click(screen.getByRole("button", { name: "Retry sync" }));

    await waitFor(() => {
      expect(queueSpy).toHaveBeenCalledTimes(queueCallsBefore + 1); // probe only, no loadQueue
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent(
      PLAYBACK_SYNC_ERROR_MESSAGE
    );
  });

  it("pins the active item in queue during Retry when it was deleted on the server", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    queueSpy.mockResolvedValue({
      queue: [
        {
          ...baseQueue[0]!,
          id: 2,
          title: "Episode 2",
          audioUrl: "https://example.com/2.mp3",
          playback: null,
        },
      ],
      activePlayback: {
        episodeId: 2,
        lastUpdated: "2026-05-22T09:00:00Z",
      },
    });

    await user.click(screen.getByRole("button", { name: "Retry sync" }));
    await waitFor(() => {
      expect(screen.getByTestId("queue-size")).toHaveTextContent("2");
    });
    expect(screen.getByTestId("current-title")).toHaveTextContent("Episode 1");
  });

  it("applies server position when switching to a different episode after syncError", async () => {
    const user = userEvent.setup();
    const queueSpy = vi.mocked(api.playback.queue);
    const getSpy = vi.mocked(api.playback.get);
    const secondEpisode: PlaybackQueueEpisode = {
      ...baseQueue[0]!,
      id: 2,
      title: "Episode 2",
      audioUrl: "https://example.com/2.mp3",
      playback: {
        episodeId: 2,
        positionSeconds: 10,
        lastUpdated: "2026-05-22T08:00:00Z",
      },
    };
    queueSpy.mockResolvedValue({
      queue: [...baseQueue, secondEpisode],
      activePlayback: {
        episodeId: 1,
        lastUpdated: "2026-05-22T08:00:00Z",
      },
    });

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("queue-size")).toHaveTextContent("2");
    });

    // Put provider into syncError state.
    queueSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    // Switching to Episode 2 must still apply Episode 2's fresher server position (777).
    getSpy.mockResolvedValueOnce({
      playback: {
        episodeId: 2,
        positionSeconds: 777,
        lastUpdated: "2026-05-22T12:00:00Z",
      },
    });
    await user.click(screen.getByRole("button", { name: "Play second" }));
    await emitAudioReady(FakeAudio.first);

    await waitFor(() => {
      expect(screen.getByTestId("current-title")).toHaveTextContent("Episode 2");
      expect(screen.getByTestId("sync-error")).toHaveTextContent("");
    });
    expect(FakeAudio.first.currentTime).toBe(777);
  });

  it("resets consecutive failure counter on clearSyncError and on HTTP 500", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const updateSpy = vi.mocked(api.playback.update);

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    // 2 consecutive connectivity errors show the banner.
    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
      await vi.advanceTimersByTimeAsync(15000);
    });
    await waitFor(() => {
      expect(screen.getByTestId("sync-error")).toHaveTextContent(
        PLAYBACK_SYNC_ERROR_MESSAGE
      );
    });

    // After Dismiss, a single background tick failure must NOT immediately re-show the banner.
    await user.click(screen.getByRole("button", { name: "Dismiss sync" }));
    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent("");

    // An HTTP 500 breaks the streak, so the next single connectivity failure still stays silent.
    updateSpy.mockRejectedValueOnce(new ApiError("Server error", "INTERNAL", 500));
    updateSpy.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15000);
      await vi.advanceTimersByTimeAsync(15000);
    });
    expect(screen.getByTestId("sync-error")).toHaveTextContent("");
  });

  it("still runs reconcileFailedCompletion when completion update aborts with AbortError", async () => {
    const user = userEvent.setup();
    const updateSpy = vi.mocked(api.playback.update);
    const episodeGetSpy = vi.spyOn(api.episodes, "get").mockResolvedValue({
      episode: {
        ...baseQueue[0]!,
        isListened: true,
      },
    });

    render(
      <PlaybackProvider>
        <SyncHarness />
      </PlaybackProvider>
    );
    await waitFor(() => {
      expect(screen.getByTestId("loading")).toHaveTextContent("no");
    });

    await user.click(screen.getByRole("button", { name: "Toggle play" }));
    await emitAudioReady();
    await waitFor(() => {
      expect(screen.getByTestId("playing")).toHaveTextContent("yes");
    });

    const abortError = new DOMException("Aborted", "AbortError");
    updateSpy.mockRejectedValueOnce(abortError);
    const audio = FakeAudio.first;
    act(() => {
      audio.currentTime = 1800;
      audio.ended = true;
      audio.emit("ended");
    });

    await waitFor(() => {
      expect(episodeGetSpy).toHaveBeenCalledWith(1);
    });
  });
});
