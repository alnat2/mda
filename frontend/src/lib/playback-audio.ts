import type { PlaybackSpeedLabel } from "@/components/mda/playback";

type AudioSourceEpisode = {
  id: number;
  type?: "episode" | "audiobook";
  audiobookId?: number;
  trackId?: number;
  audioUrl?: string;
};

export function getAudioSourceUrl(episode: AudioSourceEpisode) {
  if (episode.audioUrl && episode.audioUrl.startsWith("/api/")) {
    return `${window.location.origin}${episode.audioUrl}`;
  }
  if (episode.type === "audiobook" || episode.audiobookId) {
    const bookId = episode.audiobookId ?? episode.id;
    const trId = episode.trackId;
    if (trId) {
      return `${window.location.origin}/api/audiobooks/${bookId}/tracks/${trId}/audio`;
    }
  }
  return `${window.location.origin}/api/episodes/${episode.id}/audio`;
}

export function playbackRateFromLabel(label: PlaybackSpeedLabel) {
  return Number(label.replace("Speed ", "").replace("x", "")) || 1;
}

export function applyPlaybackRate(
  audio: HTMLAudioElement,
  speedLabel: PlaybackSpeedLabel
) {
  const nextRate = playbackRateFromLabel(speedLabel);
  audio.defaultPlaybackRate = nextRate;
  audio.playbackRate = nextRate;
}

export function clampPosition(
  positionSeconds: number,
  durationSeconds?: number | null
) {
  const safePosition = Number.isFinite(positionSeconds) ? positionSeconds : 0;
  const nonNegativePosition = Math.max(0, safePosition);
  if (
    !durationSeconds ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0
  ) {
    return nonNegativePosition;
  }
  return Math.min(durationSeconds, nonNegativePosition);
}

export function getPositiveDuration(...values: Array<number | null | undefined>) {
  return (
    values.find(
      (value): value is number =>
        typeof value === "number" && Number.isFinite(value) && value > 0
    ) ?? 0
  );
}

export function readAudioDuration(audio: HTMLAudioElement) {
  return getPositiveDuration(audio.duration);
}

export async function attemptAudioPlay(
  audio: HTMLAudioElement,
  onFailure: (error: unknown) => void,
  isActive?: () => boolean
) {
  try {
    await audio.play();
    if (isActive && !isActive()) {
      return null;
    }
    return null;
  } catch (error) {
    if (isActive && !isActive()) {
      return null;
    }
    if (error instanceof DOMException && error.name === "AbortError") {
      return null;
    }
    onFailure(error);
    return error;
  }
}

export function describeAudioError(error: unknown) {
  if (error instanceof DOMException) {
    return `${error.name}: ${error.message || "Playback was blocked."}`;
  }

  if (error instanceof Error) {
    return error.message;
  }

  return "Playback failed.";
}

export function describeMediaError(error: MediaError | null) {
  if (!error) {
    return "Media failed to load.";
  }

  switch (error.code) {
    case MediaError.MEDIA_ERR_ABORTED:
      return "Media loading was aborted.";
    case MediaError.MEDIA_ERR_NETWORK:
      return "Network error while loading audio.";
    case MediaError.MEDIA_ERR_DECODE:
      return "Audio could not be decoded.";
    case MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
      return "Audio source is not supported.";
    default:
      return error.message || "Media failed to load.";
  }
}

export function setAudioPosition(
  audio: HTMLAudioElement,
  positionSeconds: number
) {
  try {
    audio.currentTime = positionSeconds;
    return true;
  } catch {
    return false;
  }
}

const SEEK_EPSILON_SECONDS = 0.5;
const SEEK_READY_FALLBACK_TIMEOUT_MS = 12_000;

function waitForPositionedReadiness(
  audio: HTMLAudioElement,
  positionSeconds: number,
  setPositionSeconds: (positionSeconds: number) => void,
  onReady: () => void,
  onFailure: () => void,
  options: {
    isValid?: () => boolean;
    failOnSeekError?: boolean;
  } = {}
) {
  let settled = false;
  let positionApplied = false;
  let awaitingSeek = false;
  let canPlayAfterSeek = false;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;

  const clearFallbackTimer = () => {
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
  };

  const cleanup = () => {
    clearFallbackTimer();
    audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
    audio.removeEventListener("canplay", handleCanPlay);
    audio.removeEventListener("seeked", handleSeeked);
    audio.removeEventListener("error", handleError);
  };

  const cancel = () => {
    if (settled) {
      return;
    }
    settled = true;
    cleanup();
  };

  const finish = () => {
    if (settled) {
      return;
    }
    settled = true;
    cleanup();
    onReady();
  };

  const fail = () => {
    if (settled) {
      return;
    }
    settled = true;
    cleanup();
    onFailure();
  };

  const ensureValid = () => {
    if (options.isValid && !options.isValid()) {
      cancel();
      return false;
    }
    return true;
  };

  const armFallbackTimer = () => {
    if (fallbackTimer !== null || settled) {
      return;
    }
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      if (settled) {
        return;
      }
      if (!ensureValid()) {
        return;
      }
      awaitingSeek = false;
      finish();
    }, SEEK_READY_FALLBACK_TIMEOUT_MS);
  };

  const tryFinish = () => {
    if (settled || !ensureValid()) {
      return;
    }
    if (!positionApplied || awaitingSeek || audio.seeking) {
      return;
    }
    if (
      canPlayAfterSeek ||
      audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    ) {
      finish();
    }
  };

  const applyPosition = (isFinalAttempt = false) => {
    if (settled || positionApplied) {
      return;
    }
    if (!ensureValid()) {
      return;
    }
    if (audio.readyState < HTMLMediaElement.HAVE_METADATA) {
      return;
    }

    const target = clampPosition(
      positionSeconds,
      readAudioDuration(audio) || undefined
    );
    const needsSeek =
      Math.abs(audio.currentTime - target) > SEEK_EPSILON_SECONDS;

    if (!needsSeek) {
      positionApplied = true;
      awaitingSeek = false;
      setPositionSeconds(target);
      return;
    }

    const applied = setAudioPosition(audio, target);
    if (!applied) {
      awaitingSeek = false;
      setPositionSeconds(0);
      if (isFinalAttempt) {
        if (options.failOnSeekError) {
          fail();
          return;
        }
        positionApplied = true;
      }
      return;
    }

    positionApplied = true;
    setPositionSeconds(target);
    awaitingSeek =
      Boolean(audio.seeking) ||
      Math.abs(audio.currentTime - target) > SEEK_EPSILON_SECONDS;
    if (awaitingSeek) {
      canPlayAfterSeek = false;
      if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
        armFallbackTimer();
      }
    }
  };

  function handleLoadedMetadata() {
    applyPosition(false);
    tryFinish();
  }

  function handleCanPlay() {
    if (settled || !ensureValid()) {
      return;
    }
    if (!positionApplied) {
      applyPosition(true);
    }
    if (settled) {
      return;
    }
    if (awaitingSeek || audio.seeking) {
      if (positionApplied) {
        armFallbackTimer();
      }
      return;
    }
    canPlayAfterSeek = true;
    tryFinish();
  }

  function handleSeeked() {
    if (settled || !ensureValid()) {
      return;
    }
    if (awaitingSeek) {
      awaitingSeek = false;
    }
    tryFinish();
  }

  function handleError() {
    if (settled || !ensureValid()) {
      return;
    }
    fail();
  }

  const attach = () => {
    if (settled) {
      return;
    }
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("canplay", handleCanPlay);
    audio.addEventListener("seeked", handleSeeked);
    audio.addEventListener("error", handleError);
  };

  const checkCurrentState = () => {
    applyPosition(audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA);
    tryFinish();
  };

  return { attach, cancel, checkCurrentState };
}

export function reloadAudioSourceAtPosition(
  audio: HTMLAudioElement,
  positionSeconds: number,
  setPositionSeconds: (positionSeconds: number) => void,
  onReady: () => void,
  onFailure: () => void
) {
  const coordinator = waitForPositionedReadiness(
    audio,
    positionSeconds,
    setPositionSeconds,
    onReady,
    onFailure,
    { failOnSeekError: true }
  );

  coordinator.attach();
  audio.load();

  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
    queueMicrotask(() => {
      coordinator.checkCurrentState();
    });
  }

  return coordinator.cancel;
}

export function primeAudioSource(
  audio: HTMLAudioElement,
  episode: AudioSourceEpisode,
  speedLabel: PlaybackSpeedLabel,
  positionSeconds: number,
  setPositionSeconds: (positionSeconds: number) => void,
  markPrimed: () => void,
  onReady: () => void,
  onFailure: () => void,
  isActive?: () => boolean,
  forceReload?: boolean
) {
  const targetSrc = getAudioSourceUrl(episode);
  const sourceChanged = !audio.src.includes(targetSrc);
  const hasError = audio.error !== null;
  const needsLoad = sourceChanged || hasError || Boolean(forceReload);

  const coordinator = waitForPositionedReadiness(
    audio,
    positionSeconds,
    setPositionSeconds,
    onReady,
    onFailure,
    {
      isValid: () =>
        (!isActive || isActive()) && audio.src.includes(targetSrc),
    }
  );

  if (needsLoad) {
    if (sourceChanged || forceReload) {
      audio.src = targetSrc;
    }
    audio.load();
    markPrimed();
    applyPlaybackRate(audio, speedLabel);
    coordinator.attach();
    return coordinator.cancel;
  }

  applyPlaybackRate(audio, speedLabel);
  coordinator.attach();

  if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) {
    coordinator.checkCurrentState();
  }

  return coordinator.cancel;
}
