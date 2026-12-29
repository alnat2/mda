import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clampPosition,
  primeAudioSource,
  reloadAudioSourceAtPosition,
} from "./playback-audio";

class MockAudio {
  src = "";
  duration = 0;
  readyState = 0;
  seeking = false;
  playbackRate = 1;
  defaultPlaybackRate = 1;
  error: MediaError | null = null;
  paused = true;
  throwOnCurrentTimeSet = false;
  skipCurrentTimeUpdateOnSet = false;
  setSeekingOnCurrentTimeSet = false;
  private currentTimeValue = 0;
  private listeners = new Map<string, Set<() => void>>();

  get currentTime() {
    return this.currentTimeValue;
  }

  set currentTime(value: number) {
    if (this.throwOnCurrentTimeSet) {
      throw new DOMException("Seek failed", "InvalidStateError");
    }
    if (!this.skipCurrentTimeUpdateOnSet) {
      this.currentTimeValue = value;
    }
    if (this.setSeekingOnCurrentTimeSet) {
      this.seeking = true;
    }
  }

  addEventListener(type: string, listener: () => void) {
    const set = this.listeners.get(type) ?? new Set<() => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }

  listenerCount(type: string) {
    return this.listeners.get(type)?.size ?? 0;
  }

  loadImpl = vi.fn(() => {
    this.readyState = 0;
    this.paused = true;
  });

  load() {
    this.loadImpl();
  }

  emit(type: string) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener();
    }
  }

  asElement() {
    return this as unknown as HTMLAudioElement;
  }
}

const expectAllListenersRemoved = (audio: MockAudio) => {
  expect(audio.listenerCount("loadedmetadata")).toBe(0);
  expect(audio.listenerCount("canplay")).toBe(0);
  expect(audio.listenerCount("seeked")).toBe(0);
  expect(audio.listenerCount("error")).toBe(0);
};

describe("clampPosition", () => {
  it("normalizes NaN, Infinity, -Infinity, and negative values to 0", () => {
    expect(clampPosition(Number.NaN, 100)).toBe(0);
    expect(clampPosition(Number.POSITIVE_INFINITY, 100)).toBe(0);
    expect(clampPosition(Number.NEGATIVE_INFINITY, 100)).toBe(0);
    expect(clampPosition(-15, 100)).toBe(0);
    expect(clampPosition(Number.NaN)).toBe(0);
  });

  it("clamps to finite positive duration and ignores invalid duration", () => {
    expect(clampPosition(250, 180)).toBe(180);
    expect(clampPosition(250, 0)).toBe(250);
    expect(clampPosition(250, Number.NaN)).toBe(250);
    expect(clampPosition(250, Number.POSITIVE_INFINITY)).toBe(250);
  });
});

describe("primeAudioSource", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const bookEpisode = {
    id: 1,
    type: "audiobook" as const,
    audiobookId: 1,
    trackId: 2,
    audioUrl: "/api/audiobooks/1/tracks/2/audio",
  };

  it("waits for seeked and canplay before calling onReady when positionSeconds > 0", () => {
    const audio = new MockAudio();
    audio.setSeekingOnCurrentTimeSet = true;
    const setPosition = vi.fn();
    const markPrimed = vi.fn();
    const onReady = vi.fn();
    const onFailure = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      240,
      setPosition,
      markPrimed,
      onReady,
      onFailure
    );

    expect(markPrimed).toHaveBeenCalledTimes(1);

    audio.duration = 1800;
    audio.readyState = 1;
    audio.emit("loadedmetadata");

    expect(audio.currentTime).toBe(240);
    expect(setPosition).toHaveBeenCalledWith(240);
    expect(audio.seeking).toBe(true);
    expect(onReady).not.toHaveBeenCalled();

    // canplay arriving while seeking must not trigger onReady
    audio.readyState = 4;
    audio.emit("canplay");
    expect(onReady).not.toHaveBeenCalled();

    // seeked completes with buffered data -> ready exactly once
    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFailure).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);

    // Duplicate late events are ignored
    audio.emit("loadedmetadata");
    audio.emit("canplay");
    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("resets stale canplay emitted before seek starts and waits for fresh canplay after seeked", () => {
    const audio = new MockAudio();
    audio.setSeekingOnCurrentTimeSet = true;
    const onReady = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      300,
      vi.fn(),
      vi.fn(),
      onReady,
      vi.fn()
    );

    // canplay arrives early at metadata level before seek completes
    audio.duration = 1200;
    audio.readyState = 1;
    audio.emit("canplay");
    expect(audio.currentTime).toBe(300);
    expect(audio.seeking).toBe(true);
    expect(onReady).not.toHaveBeenCalled();

    // seeked fires while readyState is still HAVE_METADATA (1) -> must wait for fresh canplay
    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).not.toHaveBeenCalled();

    audio.emit("canplay");
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);
  });

  it("waits for canplay when seeked arrives before readyState reaches HAVE_FUTURE_DATA", () => {
    const audio = new MockAudio();
    audio.setSeekingOnCurrentTimeSet = true;
    const onReady = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      120,
      vi.fn(),
      vi.fn(),
      onReady,
      vi.fn()
    );

    audio.duration = 600;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(onReady).not.toHaveBeenCalled();

    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).not.toHaveBeenCalled();

    audio.readyState = 3;
    audio.emit("canplay");
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);
  });

  it("does not wait for seeked when starting from position 0", () => {
    const audio = new MockAudio();
    const onReady = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      0,
      vi.fn(),
      vi.fn(),
      onReady,
      vi.fn()
    );

    audio.duration = 600;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(onReady).not.toHaveBeenCalled();

    audio.readyState = 4;
    audio.emit("canplay");
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);
  });

  it("waits for seeked when currentTime does not update synchronously even if seeking is still false", () => {
    const audio = new MockAudio();
    audio.skipCurrentTimeUpdateOnSet = true;
    const onReady = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      120,
      vi.fn(),
      vi.fn(),
      onReady,
      vi.fn()
    );

    audio.duration = 600;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(audio.currentTime).toBe(0);
    expect(onReady).not.toHaveBeenCalled();

    audio.readyState = 4;
    audio.emit("canplay");
    expect(onReady).not.toHaveBeenCalled();

    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);
  });

  it("preserves requested target when duration is 0 and finishes via 12s fallback if seeked never arrives", () => {
    vi.useFakeTimers();
    const audio = new MockAudio();
    audio.skipCurrentTimeUpdateOnSet = true;
    const setPosition = vi.fn();
    const onReady = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      7200,
      setPosition,
      vi.fn(),
      onReady,
      vi.fn()
    );

    // Progressive MP3 with unknown duration (0)
    audio.duration = 0;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(setPosition).toHaveBeenCalledWith(7200);
    expect(onReady).not.toHaveBeenCalled();

    // canplay arrives -> arms single 12s fallback timer
    audio.readyState = 4;
    audio.emit("canplay");
    expect(onReady).not.toHaveBeenCalled();

    vi.advanceTimersByTime(11_999);
    expect(onReady).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);

    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("fires fallback timer once even when audio.seeking remains true and does not re-arm on canplay", () => {
    vi.useFakeTimers();
    const audio = new MockAudio();
    audio.setSeekingOnCurrentTimeSet = true;
    const onReady = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      90,
      vi.fn(),
      vi.fn(),
      onReady,
      vi.fn()
    );

    // readyState is already HAVE_FUTURE_DATA at loadedmetadata -> arms timer immediately
    audio.duration = 600;
    audio.readyState = 4;
    audio.emit("loadedmetadata");
    expect(audio.seeking).toBe(true);
    expect(onReady).not.toHaveBeenCalled();

    // Subsequent canplay after 5s must NOT reset the 12s timer
    vi.advanceTimersByTime(5_000);
    audio.emit("canplay");
    expect(onReady).not.toHaveBeenCalled();

    vi.advanceTimersByTime(7_000);
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);

    // Late events after fallback finish do nothing
    audio.seeking = false;
    audio.emit("seeked");
    audio.emit("canplay");
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it("clamps target to duration and normalizes NaN/Infinity/negative inputs to 0", () => {
    const audioClamp = new MockAudio();
    const setPositionClamp = vi.fn();
    primeAudioSource(
      audioClamp.asElement(),
      bookEpisode,
      "Speed 1x",
      999,
      setPositionClamp,
      vi.fn(),
      vi.fn(),
      vi.fn()
    );
    audioClamp.duration = 300;
    audioClamp.readyState = 4;
    audioClamp.emit("loadedmetadata");
    expect(audioClamp.currentTime).toBe(300);
    expect(setPositionClamp).toHaveBeenCalledWith(300);

    for (const badPos of [Number.NaN, Number.POSITIVE_INFINITY, -10]) {
      const audio = new MockAudio();
      const setPosition = vi.fn();
      const onReady = vi.fn();
      primeAudioSource(
        audio.asElement(),
        bookEpisode,
        "Speed 1x",
        badPos,
        setPosition,
        vi.fn(),
        onReady,
        vi.fn()
      );
      audio.duration = 300;
      audio.readyState = 4;
      audio.emit("loadedmetadata");
      expect(audio.currentTime).toBe(0);
      expect(setPosition).toHaveBeenCalledWith(0);
      expect(onReady).toHaveBeenCalledTimes(1);
    }
  });

  it("does not deadlock when setAudioPosition returns false in primeAudioSource", () => {
    const audio = new MockAudio();
    audio.throwOnCurrentTimeSet = true;
    const setPosition = vi.fn();
    const onReady = vi.fn();
    const onFailure = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      150,
      setPosition,
      vi.fn(),
      onReady,
      onFailure
    );

    audio.duration = 600;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(setPosition).toHaveBeenCalledWith(0);
    expect(onReady).not.toHaveBeenCalled();

    audio.readyState = 4;
    audio.emit("canplay");
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFailure).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);
  });

  it("cleans up all 4 listeners and fallback timer on error, cancel, and inactive source", () => {
    vi.useFakeTimers();

    // Error path
    const errAudio = new MockAudio();
    errAudio.setSeekingOnCurrentTimeSet = true;
    const onReadyErr = vi.fn();
    const onFailureErr = vi.fn();
    primeAudioSource(
      errAudio.asElement(),
      bookEpisode,
      "Speed 1x",
      120,
      vi.fn(),
      vi.fn(),
      onReadyErr,
      onFailureErr
    );
    errAudio.duration = 600;
    errAudio.readyState = 4;
    errAudio.emit("loadedmetadata");
    errAudio.emit("error");
    expect(onFailureErr).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(errAudio);
    vi.advanceTimersByTime(15_000);
    expect(onReadyErr).not.toHaveBeenCalled();

    // Cancel path
    const cancelAudio = new MockAudio();
    cancelAudio.setSeekingOnCurrentTimeSet = true;
    const onReadyCancel = vi.fn();
    const cancel = primeAudioSource(
      cancelAudio.asElement(),
      bookEpisode,
      "Speed 1x",
      120,
      vi.fn(),
      vi.fn(),
      onReadyCancel,
      vi.fn()
    );
    cancelAudio.duration = 600;
    cancelAudio.readyState = 4;
    cancelAudio.emit("loadedmetadata");
    cancel();
    expectAllListenersRemoved(cancelAudio);
    vi.advanceTimersByTime(15_000);
    cancelAudio.emit("seeked");
    expect(onReadyCancel).not.toHaveBeenCalled();

    // isActive() === false path
    let active = true;
    const staleAudio = new MockAudio();
    const onReadyStale = vi.fn();
    const onFailureStale = vi.fn();
    primeAudioSource(
      staleAudio.asElement(),
      bookEpisode,
      "Speed 1x",
      120,
      vi.fn(),
      vi.fn(),
      onReadyStale,
      onFailureStale,
      () => active
    );
    active = false;
    staleAudio.duration = 600;
    staleAudio.readyState = 4;
    staleAudio.emit("loadedmetadata");
    expect(onReadyStale).not.toHaveBeenCalled();
    expect(onFailureStale).not.toHaveBeenCalled();
    expectAllListenersRemoved(staleAudio);

    // Changed src path (isValid rejects events from old src)
    const switchedSrcAudio = new MockAudio();
    const onReadySwitched = vi.fn();
    const onFailureSwitched = vi.fn();
    primeAudioSource(
      switchedSrcAudio.asElement(),
      bookEpisode,
      "Speed 1x",
      120,
      vi.fn(),
      vi.fn(),
      onReadySwitched,
      onFailureSwitched
    );
    switchedSrcAudio.src = `${window.location.origin}/api/episodes/999/audio`;
    switchedSrcAudio.duration = 600;
    switchedSrcAudio.readyState = 4;
    switchedSrcAudio.emit("loadedmetadata");
    switchedSrcAudio.emit("canplay");
    expect(onReadySwitched).not.toHaveBeenCalled();
    expect(onFailureSwitched).not.toHaveBeenCalled();
    expectAllListenersRemoved(switchedSrcAudio);
  });

  it("attaches listeners before seeking when reusing an already loaded source", () => {
    const audio = new MockAudio();
    audio.src = `${window.location.origin}${bookEpisode.audioUrl}`;
    audio.duration = 600;
    audio.readyState = 4;
    audio.setSeekingOnCurrentTimeSet = true;
    const onReady = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      180,
      vi.fn(),
      vi.fn(),
      onReady,
      vi.fn()
    );

    expect(audio.currentTime).toBe(180);
    expect(audio.seeking).toBe(true);
    expect(audio.listenerCount("seeked")).toBe(1);
    expect(onReady).not.toHaveBeenCalled();

    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);
  });

  it("does not deadlock when reusing a ready source and setAudioPosition returns false", () => {
    const audio = new MockAudio();
    audio.src = `${window.location.origin}${bookEpisode.audioUrl}`;
    audio.duration = 600;
    audio.readyState = 4;
    audio.throwOnCurrentTimeSet = true;
    const setPosition = vi.fn();
    const onReady = vi.fn();
    const onFailure = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      180,
      setPosition,
      vi.fn(),
      onReady,
      onFailure
    );

    expect(setPosition).toHaveBeenCalledWith(0);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFailure).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);
  });

  it("retries setAudioPosition on canplay in primeAudioSource and waits for seeked", () => {
    const audio = new MockAudio();
    audio.throwOnCurrentTimeSet = true;
    audio.setSeekingOnCurrentTimeSet = true;
    const setPosition = vi.fn();
    const onReady = vi.fn();
    const onFailure = vi.fn();

    primeAudioSource(
      audio.asElement(),
      bookEpisode,
      "Speed 1x",
      240,
      setPosition,
      vi.fn(),
      onReady,
      onFailure
    );

    audio.duration = 600;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(setPosition).toHaveBeenCalledWith(0);
    expect(onReady).not.toHaveBeenCalled();
    expect(onFailure).not.toHaveBeenCalled();

    audio.throwOnCurrentTimeSet = false;
    audio.readyState = 4;
    audio.emit("canplay");
    expect(audio.currentTime).toBe(240);
    expect(setPosition).toHaveBeenLastCalledWith(240);
    expect(audio.seeking).toBe(true);
    expect(onReady).not.toHaveBeenCalled();

    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFailure).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);
  });
});

describe("reloadAudioSourceAtPosition", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for seeked even when canplay arrives while audio.seeking is true", () => {
    const audio = new MockAudio();
    audio.setSeekingOnCurrentTimeSet = true;
    const onReady = vi.fn();
    const onFailure = vi.fn();

    reloadAudioSourceAtPosition(
      audio.asElement(),
      420,
      vi.fn(),
      onReady,
      onFailure
    );

    audio.duration = 1200;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(audio.currentTime).toBe(420);
    expect(onReady).not.toHaveBeenCalled();

    audio.readyState = 4;
    audio.emit("canplay");
    expect(onReady).not.toHaveBeenCalled();

    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFailure).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);
  });

  it("waits for seeked in the microtask path when readyState >= HAVE_FUTURE_DATA after load()", async () => {
    const audio = new MockAudio();
    audio.setSeekingOnCurrentTimeSet = true;
    // Simulate a browser/mock keeping readyState >= HAVE_FUTURE_DATA immediately after load()
    audio.loadImpl.mockImplementation(() => {
      audio.readyState = 4;
      audio.duration = 1200;
    });
    const onReady = vi.fn();

    reloadAudioSourceAtPosition(
      audio.asElement(),
      150,
      vi.fn(),
      onReady,
      vi.fn()
    );

    await Promise.resolve();
    expect(audio.currentTime).toBe(150);
    expect(audio.seeking).toBe(true);
    expect(onReady).not.toHaveBeenCalled();

    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
    expectAllListenersRemoved(audio);
  });

  it("retries setAudioPosition on canplay when loadedmetadata seek fails transiently", () => {
    const audio = new MockAudio();
    audio.throwOnCurrentTimeSet = true;
    audio.setSeekingOnCurrentTimeSet = true;
    const setPosition = vi.fn();
    const onReady = vi.fn();
    const onFailure = vi.fn();

    reloadAudioSourceAtPosition(
      audio.asElement(),
      200,
      setPosition,
      onReady,
      onFailure
    );

    audio.duration = 600;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(setPosition).toHaveBeenCalledWith(0);
    expect(onFailure).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();

    // Seek succeeds on canplay -> waits for seeked, then calls onReady
    audio.throwOnCurrentTimeSet = false;
    audio.readyState = 4;
    audio.emit("canplay");
    expect(audio.currentTime).toBe(200);
    expect(setPosition).toHaveBeenLastCalledWith(200);
    expect(audio.seeking).toBe(true);
    expect(onFailure).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();

    audio.seeking = false;
    audio.emit("seeked");
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onFailure).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);
  });

  it("calls onFailure and cleans up when setAudioPosition fails on both loadedmetadata and canplay", () => {
    const audio = new MockAudio();
    audio.throwOnCurrentTimeSet = true;
    const setPosition = vi.fn();
    const onReady = vi.fn();
    const onFailure = vi.fn();

    reloadAudioSourceAtPosition(
      audio.asElement(),
      200,
      setPosition,
      onReady,
      onFailure
    );

    audio.duration = 600;
    audio.readyState = 1;
    audio.emit("loadedmetadata");
    expect(setPosition).toHaveBeenCalledWith(0);
    expect(onFailure).not.toHaveBeenCalled();

    audio.readyState = 4;
    audio.emit("canplay");
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);
  });

  it("cleans up all 4 listeners and fallback timer on error, cancel, and 12s fallback", () => {
    vi.useFakeTimers();

    // error path
    const errAudio = new MockAudio();
    const onReadyErr = vi.fn();
    const onFailureErr = vi.fn();
    reloadAudioSourceAtPosition(
      errAudio.asElement(),
      120,
      vi.fn(),
      onReadyErr,
      onFailureErr
    );
    errAudio.emit("error");
    expect(onFailureErr).toHaveBeenCalledTimes(1);
    expect(onReadyErr).not.toHaveBeenCalled();
    expectAllListenersRemoved(errAudio);

    // cancel path
    const cancelAudio = new MockAudio();
    cancelAudio.setSeekingOnCurrentTimeSet = true;
    const onReadyCancel = vi.fn();
    const cancel = reloadAudioSourceAtPosition(
      cancelAudio.asElement(),
      120,
      vi.fn(),
      onReadyCancel,
      vi.fn()
    );
    cancelAudio.duration = 600;
    cancelAudio.readyState = 4;
    cancelAudio.emit("loadedmetadata");
    cancel();
    expectAllListenersRemoved(cancelAudio);
    vi.advanceTimersByTime(15_000);
    cancelAudio.emit("seeked");
    expect(onReadyCancel).not.toHaveBeenCalled();

    // 12s fallback path
    const stuckAudio = new MockAudio();
    stuckAudio.setSeekingOnCurrentTimeSet = true;
    const onReadyFallback = vi.fn();
    const onFailureFallback = vi.fn();
    reloadAudioSourceAtPosition(
      stuckAudio.asElement(),
      120,
      vi.fn(),
      onReadyFallback,
      onFailureFallback
    );
    stuckAudio.duration = 600;
    stuckAudio.readyState = 4;
    stuckAudio.emit("loadedmetadata");
    expect(onReadyFallback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(11_999);
    expect(onReadyFallback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onReadyFallback).toHaveBeenCalledTimes(1);
    expect(onFailureFallback).not.toHaveBeenCalled();
    expectAllListenersRemoved(stuckAudio);
  });

  it("fails immediately in the microtask path when readyState >= HAVE_FUTURE_DATA and setAudioPosition fails", async () => {
    const audio = new MockAudio();
    audio.throwOnCurrentTimeSet = true;
    audio.loadImpl.mockImplementation(() => {
      audio.readyState = 4;
      audio.duration = 1200;
    });
    const setPosition = vi.fn();
    const onReady = vi.fn();
    const onFailure = vi.fn();

    reloadAudioSourceAtPosition(
      audio.asElement(),
      150,
      setPosition,
      onReady,
      onFailure
    );

    await Promise.resolve();
    expect(setPosition).toHaveBeenCalledWith(0);
    expect(onFailure).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
    expectAllListenersRemoved(audio);
  });
});
