import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";

import {
  defaultAudiobookPlaybackSpeed,
  defaultPlaybackSpeed,
  isPlaybackSpeedLabel,
  type PlaybackSpeedLabel,
} from "@/components/mda/playback";
import { api, type PlaybackState } from "./api";
import {
  clampPosition,
  getPositiveDuration,
  setAudioPosition,
} from "./playback-audio";
import type { QueueEpisode } from "./playback-context-types";
import {
  isConnectivityError,
  PLAYBACK_SYNC_ERROR_MESSAGE,
} from "./playback-sync-errors";
import {
  activePlaybackKey,
  isAudiobookQueueItem,
  playbackMediaSourceKey,
  queueItemKey,
  type QueueItemKey,
} from "./playback-queue";
import { useLatestRequest } from "./use-latest-request";

type UsePlaybackSyncOptions = {
  audioRef: RefObject<HTMLAudioElement | null>;
  sourcePrimedRef: RefObject<boolean>;
  sourceReadyRef: RefObject<boolean>;
  currentEpisodeRef: RefObject<QueueEpisode | null>;
  queueRevisionRef: RefObject<number>;
  selectionGenerationRef: RefObject<number>;
  activeMediaDurationRef: RefObject<{
    sourceKey: string;
    durationSeconds: number;
  } | null>;
  playingRef: RefObject<boolean>;
  playing: boolean;
  currentItemKey: QueueItemKey | undefined;
  setQueue: Dispatch<SetStateAction<QueueEpisode[]>>;
  setActiveItemKey: Dispatch<SetStateAction<QueueItemKey | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
  setPositionSeconds: Dispatch<SetStateAction<number>>;
  setSpeedLabel: Dispatch<SetStateAction<PlaybackSpeedLabel>>;
  setAudiobookSpeedLabel: Dispatch<SetStateAction<PlaybackSpeedLabel>>;
};

function isNewerPlaybackState(
  nextPlayback: PlaybackState | null,
  currentPlayback: PlaybackState | null | undefined
) {
  if (!nextPlayback) {
    return false;
  }
  if (!currentPlayback) {
    return true;
  }

  const nextTime = new Date(nextPlayback.lastUpdated).getTime();
  const currentTime = new Date(currentPlayback.lastUpdated).getTime();
  if (Number.isNaN(nextTime) || Number.isNaN(currentTime) || nextTime === currentTime) {
    return nextPlayback.positionSeconds !== currentPlayback.positionSeconds;
  }

  return nextTime >= currentTime;
}

function playbackDurationSeconds(
  episode: QueueEpisode,
  activeMediaDurationRef: RefObject<{
    sourceKey: string;
    durationSeconds: number;
  } | null>
) {
  const sourceKey = playbackMediaSourceKey(episode);
  if (
    activeMediaDurationRef.current &&
    activeMediaDurationRef.current.sourceKey === sourceKey &&
    activeMediaDurationRef.current.durationSeconds > 0
  ) {
    return activeMediaDurationRef.current.durationSeconds;
  }
  return getPositiveDuration(episode.duration);
}

export function usePlaybackSync({
  audioRef,
  sourcePrimedRef,
  sourceReadyRef,
  currentEpisodeRef,
  queueRevisionRef,
  selectionGenerationRef,
  activeMediaDurationRef,
  playingRef,
  playing,
  currentItemKey,
  setQueue,
  setActiveItemKey,
  setLoading,
  setPositionSeconds,
  setSpeedLabel,
  setAudiobookSpeedLabel,
}: UsePlaybackSyncOptions) {
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const queueRequests = useLatestRequest();
  const probeRequests = useLatestRequest();
  const settingsRequests = useLatestRequest();
  const [syncError, setSyncError] = useState<string | null>(null);
  const syncErrorRef = useRef<string | null>(null);
  const consecutiveConnectivityFailuresRef = useRef(0);
  const inFlightProbeRef = useRef<Promise<boolean> | null>(null);
  const flushInFlightRef = useRef<Promise<boolean> | null>(null);
  const retryInFlightRef = useRef(false);
  const dirtyPlaybackRef = useRef(
    new Map<
      string,
      { episode: QueueEpisode; positionSeconds: number; didSeek: boolean }
    >()
  );
  const completedPlaybackTargetsRef = useRef(new Set<string>());
  const pendingPlaybackWritesRef = useRef(
    new Map<string, Promise<unknown>>()
  );

  const recordSyncSuccess = useCallback(() => {
    consecutiveConnectivityFailuresRef.current = 0;
    syncErrorRef.current = null;
    setSyncError(null);
  }, []);

  const recordSyncFailure = useCallback(
    (
      error: unknown,
      options: { immediate?: boolean; countErrors?: boolean } = {}
    ) => {
      if (options.countErrors === false) {
        return;
      }
      if (!isConnectivityError(error)) {
        // An HTTP response (e.g. 500/404) breaks a streak of consecutive connectivity failures.
        if (
          error &&
          typeof error === "object" &&
          (error as { name?: string }).name === "ApiError"
        ) {
          consecutiveConnectivityFailuresRef.current = 0;
        }
        return;
      }
      consecutiveConnectivityFailuresRef.current += 1;
      if (
        options.immediate ||
        consecutiveConnectivityFailuresRef.current >= 2
      ) {
        syncErrorRef.current = PLAYBACK_SYNC_ERROR_MESSAGE;
        setSyncError(PLAYBACK_SYNC_ERROR_MESSAGE);
      }
    },
    []
  );

  const clearSyncError = useCallback(() => {
    consecutiveConnectivityFailuresRef.current = 0;
    syncErrorRef.current = null;
    setSyncError(null);
  }, []);

  const playbackTargetKey = useCallback((episode: QueueEpisode) => {
    return playbackMediaSourceKey(episode);
  }, []);
  const writePlaybackState = useCallback(
    (itemKey: QueueItemKey, playback: PlaybackState | null) => {
      setQueue((current) =>
        current.map((episode) =>
          queueItemKey(episode) === itemKey ? { ...episode, playback } : episode
        )
      );
    },
    [setQueue]
  );

  const commitPlayback = useCallback(
    async (
      nextPositionSeconds: number,
      options: {
        completed?: boolean;
        didSeek?: boolean;
        durationSeconds?: number;
        target?: QueueEpisode;
        immediateError?: boolean;
        countErrors?: boolean;
        onError?: (error: unknown) => void;
      } = {}
    ) => {
      const episode = options.target ?? currentEpisodeRef.current;
      if (!episode) return null;
      const isAudiobook = isAudiobookQueueItem(episode);
      const trackId = isAudiobook
        ? (episode.trackId ?? (episode.playback?.trackId as number | undefined))
        : undefined;
      const mediaID = isAudiobook
        ? (episode.audiobookId ?? episode.id)
        : episode.id;
      if (mediaID == null) return null;
      const targetKey = playbackTargetKey(episode);
      const completed = options.completed ?? false;
      if (!completed && completedPlaybackTargetsRef.current.has(targetKey)) {
        return null;
      }
      if (completed) {
        completedPlaybackTargetsRef.current.add(targetKey);
      }

      const write = (async () => {
        try {
          const durationSeconds =
            options.durationSeconds ??
            playbackDurationSeconds(episode, activeMediaDurationRef);
          const clampedPosition = Math.round(
            clampPosition(nextPositionSeconds, durationSeconds)
          );
          const response = await api.playback.update({
            ...(isAudiobook
              ? { audiobookId: mediaID, trackId }
              : { episodeId: mediaID }),
            positionSeconds: clampedPosition,
            durationSeconds: Math.round(durationSeconds),
            completed,
            didSeek: options.didSeek ?? false,
            clientUpdatedAt: new Date().toISOString(),
          });
          dirtyPlaybackRef.current.delete(targetKey);
          recordSyncSuccess();
          return response;
        } catch (error) {
          if (!completed && options.countErrors !== false) {
            if (isConnectivityError(error)) {
              dirtyPlaybackRef.current.set(targetKey, {
                episode,
                positionSeconds: nextPositionSeconds,
                didSeek: options.didSeek ?? false,
              });
            } else if (
              error &&
              typeof error === "object" &&
              (error as { name?: string }).name === "ApiError" &&
              ((error as { status?: number }).status === 400 ||
                (error as { status?: number }).status === 404)
            ) {
              dirtyPlaybackRef.current.delete(targetKey);
            }
          }
          recordSyncFailure(error, {
            immediate:
              options.immediateError ?? Boolean(completed || options.didSeek),
            countErrors: options.countErrors ?? true,
          });
          options.onError?.(error);
          return null;
        }
      })();
      pendingPlaybackWritesRef.current.set(targetKey, write);
      void write.finally(() => {
        if (pendingPlaybackWritesRef.current.get(targetKey) === write) {
          pendingPlaybackWritesRef.current.delete(targetKey);
        }
      });
      return write;
    },
    [
      activeMediaDurationRef,
      currentEpisodeRef,
      playbackTargetKey,
      recordSyncFailure,
      recordSyncSuccess,
    ]
  );

  const commitPlaybackBeacon = useCallback(
    (nextPositionSeconds: number) => {
      const episode = currentEpisodeRef.current;
      if (
        !episode ||
        typeof navigator === "undefined" ||
        !navigator.sendBeacon
      ) {
        return false;
      }

      const isAudiobook = isAudiobookQueueItem(episode);
      if (
        completedPlaybackTargetsRef.current.has(playbackTargetKey(episode))
      ) {
        return true;
      }
      const durationSeconds = playbackDurationSeconds(
        episode,
        activeMediaDurationRef
      );
      const body = JSON.stringify({
        ...(isAudiobook
          ? {
              audiobookId: episode.audiobookId ?? episode.id,
              trackId:
                episode.trackId ??
                (episode.playback?.trackId as number | undefined),
            }
          : { episodeId: episode.id }),
        positionSeconds: Math.round(
          clampPosition(nextPositionSeconds, durationSeconds)
        ),
        durationSeconds: Math.round(durationSeconds),
        completed: false,
        didSeek: false,
        clientUpdatedAt: new Date().toISOString(),
      });

      return navigator.sendBeacon(
        "/api/playback",
        new Blob([body], { type: "application/json" })
      );
    },
    [activeMediaDurationRef, currentEpisodeRef, playbackTargetKey]
  );

  const allowPlaybackProgress = useCallback(
    (episode: QueueEpisode) => {
      completedPlaybackTargetsRef.current.delete(playbackTargetKey(episode));
    },
    [playbackTargetKey]
  );

  const commitCurrentPlayback = useCallback(
    (options: { beacon?: boolean } = {}) => {
      const audio = audioRef.current;
      const episode = currentEpisodeRef.current;
      if (!audio || !episode) {
        return;
      }

      if (options.beacon && commitPlaybackBeacon(audio.currentTime)) {
        return;
      }

      if (!options.beacon) {
        const isAudiobook = isAudiobookQueueItem(episode);
        const localPlayback: PlaybackState = {
          ...(isAudiobook
            ? {
                audiobookId: episode.audiobookId ?? episode.id,
                trackId:
                  episode.trackId ??
                  (episode.playback?.trackId as number | undefined),
              }
            : { episodeId: episode.id }),
          positionSeconds: Math.round(audio.currentTime),
          lastUpdated: new Date().toISOString(),
        };
        writePlaybackState(queueItemKey(episode), localPlayback);
      }

      if (options.beacon) {
        void commitPlayback(audio.currentTime, { countErrors: false });
      } else {
        void commitPlayback(audio.currentTime, { immediateError: true });
      }
    },
    [
      audioRef,
      commitPlayback,
      commitPlaybackBeacon,
      currentEpisodeRef,
      writePlaybackState,
    ]
  );

  const commitActivePlayback = useCallback(
    async (episode: QueueEpisode | number) => {
      try {
        if (typeof episode === "number") {
          await api.playback.setActive(episode);
        } else if (isAudiobookQueueItem(episode)) {
          await api.playback.setActive({
            audiobookId: episode.audiobookId ?? episode.id,
            trackId:
              episode.trackId ??
              (episode.playback?.trackId as number | undefined),
          });
        } else {
          await api.playback.setActive(episode.id);
        }
        recordSyncSuccess();
      } catch (error) {
        console.error("Failed to update active playback", error);
        recordSyncFailure(error, { immediate: true });
      }
    },
    [recordSyncFailure, recordSyncSuccess]
  );

  const refreshPlaybackState = useCallback(
    async (
      episode: QueueEpisode,
      options: {
        applyEvenIfNotNewer?: boolean;
        isActive?: () => boolean;
        preferLocalPositionSeconds?: number;
      } = {}
    ) => {
      try {
        const targetKey = playbackTargetKey(episode);
        if (
          pendingPlaybackWritesRef.current.has(targetKey) &&
          options.preferLocalPositionSeconds !== undefined
        ) {
          const localPlayback: PlaybackState = {
            ...(isAudiobookQueueItem(episode)
              ? {
                  audiobookId: episode.audiobookId ?? episode.id,
                  trackId:
                    episode.trackId ??
                    (episode.playback?.trackId as number | undefined),
                }
              : { episodeId: episode.id }),
            positionSeconds: options.preferLocalPositionSeconds,
            lastUpdated: new Date().toISOString(),
          };
          writePlaybackState(queueItemKey(episode), localPlayback);
          return { ...episode, playback: localPlayback };
        }

        const audiobook = isAudiobookQueueItem(episode);
        const trackId = audiobook
          ? (episode.trackId ??
            (episode.playback?.trackId as number | undefined))
          : undefined;
        const response = await api.playback.get(
          audiobook
            ? {
                audiobookId: episode.audiobookId ?? episode.id,
                trackId,
              }
            : { episodeId: episode.id }
        );

        if (!isMountedRef.current || (options.isActive && !options.isActive())) {
          return episode;
        }

        const hadSyncError = syncErrorRef.current !== null;
        const currentBeforeApply = currentEpisodeRef.current;
        const isCurrentTarget =
          currentBeforeApply !== null &&
          queueItemKey(currentBeforeApply) === queueItemKey(episode) &&
          (audiobook ? currentBeforeApply.trackId === trackId : true);
        recordSyncSuccess();
        // Avoid silently jumping the currently loaded item to a diverged server position on reconnect.
        if (hadSyncError && isCurrentTarget) {
          return episode;
        }

        const nextPlayback = response.playback;
        const shouldApply =
          options.applyEvenIfNotNewer ||
          isNewerPlaybackState(nextPlayback, episode.playback);

        if (!shouldApply) {
          return episode;
        }

        const itemKey = queueItemKey(episode);
        const current = currentEpisodeRef.current;

        // Protection against stale operations for audiobooks (e.g., track changed while refresh was pending)
        if (current && queueItemKey(current) === itemKey) {
          const isSameTrack = audiobook ? current.trackId === trackId : true;
          if (!isSameTrack) {
            return episode;
          }
        }

        writePlaybackState(itemKey, nextPlayback);

        if (current && queueItemKey(current) === itemKey && nextPlayback) {
          if (!isMountedRef.current || (options.isActive && !options.isActive())) {
            return episode;
          }
          const nextPosition = clampPosition(
            nextPlayback.positionSeconds,
            playbackDurationSeconds(current, activeMediaDurationRef)
          );
          const audio = audioRef.current;
          if (audio && sourcePrimedRef.current && sourceReadyRef.current) {
            const isActivelyPlaying = !audio.paused || playingRef.current;
            const shouldSeek = !isActivelyPlaying || nextPosition > audio.currentTime;
            if (shouldSeek) {
              setAudioPosition(audio, nextPosition);
              setPositionSeconds(nextPosition);
            }
          } else {
            setPositionSeconds(nextPosition);
          }
        }

        return { ...episode, playback: nextPlayback };
      } catch (error) {
        if (isMountedRef.current && (!options.isActive || options.isActive())) {
          recordSyncFailure(error, { immediate: true });
        }
        return episode;
      }
    },
    [
      activeMediaDurationRef,
      audioRef,
      currentEpisodeRef,
      playbackTargetKey,
      playingRef,
      recordSyncFailure,
      recordSyncSuccess,
      setPositionSeconds,
      sourcePrimedRef,
      sourceReadyRef,
      writePlaybackState,
    ]
  );

  const loadPlaybackSettings = useCallback(async () => {
    const requestGeneration = settingsRequests.beginRequest();
    try {
      const response = await api.settings.get();
      if (!settingsRequests.isLatestRequest(requestGeneration)) {
        return;
      }
      const nextSpeed = response.settings.playbackSpeed;
      setSpeedLabel(
        isPlaybackSpeedLabel(nextSpeed) ? nextSpeed : defaultPlaybackSpeed
      );
      const nextAudiobookSpeed = response.settings.audiobookPlaybackSpeed;
      setAudiobookSpeedLabel(
        nextAudiobookSpeed && isPlaybackSpeedLabel(nextAudiobookSpeed)
          ? nextAudiobookSpeed
          : defaultAudiobookPlaybackSpeed
      );
    } catch (error) {
      console.error("Failed to load playback settings", error);
    }
  }, [setAudiobookSpeedLabel, setSpeedLabel, settingsRequests]);

  const probeConnection = useCallback(
    async (options: { clearOnSuccess?: boolean } = {}): Promise<boolean> => {
      if (inFlightProbeRef.current) {
        return inFlightProbeRef.current;
      }

      const requestGeneration = probeRequests.beginRequest();
      let settled = false;
      const probe = (async () => {
        try {
          await api.playback.queue();
          if (
            !isMountedRef.current ||
            !probeRequests.isLatestRequest(requestGeneration)
          ) {
            return false;
          }
          if (options.clearOnSuccess !== false) {
            recordSyncSuccess();
          }
          return true;
        } catch (error) {
          console.error("Failed to probe playback connection", error);
          if (
            isMountedRef.current &&
            probeRequests.isLatestRequest(requestGeneration)
          ) {
            recordSyncFailure(error, { immediate: true });
          }
          return false;
        } finally {
          settled = true;
          if (probeRequests.isLatestRequest(requestGeneration)) {
            inFlightProbeRef.current = null;
          }
        }
      })();

      if (!settled) {
        inFlightProbeRef.current = probe;
      }
      return probe;
    },
    [probeRequests, recordSyncFailure, recordSyncSuccess]
  );

  const flushDirtyPlayback = useCallback(
    async (options: { excludeKey?: string } = {}): Promise<boolean> => {
      if (dirtyPlaybackRef.current.size === 0) {
        return true;
      }
      if (flushInFlightRef.current) {
        return flushInFlightRef.current;
      }

      const entries = Array.from(dirtyPlaybackRef.current.entries()).filter(
        ([key]) => key !== options.excludeKey
      );
      if (entries.length === 0) {
        return true;
      }

      let settled = false;
      const flush = (async () => {
        try {
          let allSaved = true;
          for (const [, dirty] of entries) {
            if (!isMountedRef.current) {
              return false;
            }
            const saved = await commitPlayback(dirty.positionSeconds, {
              didSeek: dirty.didSeek,
              target: dirty.episode,
              immediateError: true,
            });
            if (saved === null) {
              allSaved = false;
            }
          }
          return allSaved;
        } finally {
          settled = true;
          flushInFlightRef.current = null;
        }
      })();

      if (!settled) {
        flushInFlightRef.current = flush;
      }
      return flush;
    },
    [commitPlayback]
  );

  const loadQueue = useCallback(async (options: {
    apply?: boolean;
    preserveActiveItemKey?: boolean;
    shouldApply?: () => boolean;
  } = {}) => {
    const requestGeneration = queueRequests.beginRequest();
    const selectionGeneration = selectionGenerationRef.current;
    if (options.apply !== false) queueRevisionRef.current += 1;
    try {
      const response = await api.playback.queue();
      if (!queueRequests.isLatestRequest(requestGeneration) ||
          selectionGenerationRef.current !== selectionGeneration ||
          (options.shouldApply && !options.shouldApply())) return null;
      recordSyncSuccess();
      if (options.apply !== false) {
        if (options.preserveActiveItemKey && currentEpisodeRef.current) {
          const active = currentEpisodeRef.current;
          const activeKey = queueItemKey(active);
          setQueue((current) => {
            const preserved =
              current.find((candidate) => queueItemKey(candidate) === activeKey) ??
              active;
            const mapped = response.queue.map((item) =>
              queueItemKey(item) === activeKey ? preserved : item
            );
            const hasActive = mapped.some(
              (item) => queueItemKey(item) === activeKey
            );
            return hasActive ? mapped : [preserved, ...mapped];
          });
          setActiveItemKey(activeKey);
        } else {
          setQueue(response.queue);
          const nextActiveItemKey = activePlaybackKey(response.activePlayback);
          setActiveItemKey(nextActiveItemKey !== null && response.queue.some(
            (episode) => queueItemKey(episode) === nextActiveItemKey
          ) ? nextActiveItemKey : null);
        }
      }
      return response;
    } catch (error) {
      console.error("Failed to load playback queue", error);
      if (
        isMountedRef.current &&
        queueRequests.isLatestRequest(requestGeneration) &&
        selectionGenerationRef.current === selectionGeneration &&
        (!options.shouldApply || options.shouldApply())
      ) {
        recordSyncFailure(error, { immediate: true });
      }
      return null;
    } finally {
      if (queueRequests.isLatestRequest(requestGeneration)) setLoading(false);
    }
  }, [currentEpisodeRef, queueRequests, queueRevisionRef, recordSyncFailure,
    recordSyncSuccess, selectionGenerationRef, setActiveItemKey, setLoading, setQueue]);

  const reloadQueue = useCallback(async () => {
    await loadQueue();
  }, [loadQueue]);

  const retrySync = useCallback(async () => {
    if (retryInFlightRef.current) {
      return;
    }
    retryInFlightRef.current = true;
    try {
      const audio = audioRef.current;
      const isActivelyPlaying =
        playingRef.current || (audio !== null && !audio.paused);
      if (isActivelyPlaying) {
        const reachable = await probeConnection({ clearOnSuccess: false });
        if (!reachable || !isMountedRef.current) {
          return;
        }
        const current = currentEpisodeRef.current;
        const currentTargetKey = current
          ? playbackTargetKey(current)
          : undefined;
        if (audio && current) {
          const saved = await commitPlayback(audio.currentTime, {
            immediateError: true,
          });
          if (saved === null || !isMountedRef.current) {
            return;
          }
        }
        const flushed = await flushDirtyPlayback({
          excludeKey: currentTargetKey,
        });
        if (!flushed || !isMountedRef.current) {
          return;
        }
        await loadQueue({ preserveActiveItemKey: true });
      } else {
        if (dirtyPlaybackRef.current.size > 0) {
          const reachable = await probeConnection({ clearOnSuccess: false });
          if (!reachable || !isMountedRef.current) {
            return;
          }
          const flushed = await flushDirtyPlayback();
          if (!flushed || !isMountedRef.current) {
            return;
          }
        }
        await reloadQueue();
      }
    } finally {
      retryInFlightRef.current = false;
    }
  }, [
    audioRef,
    commitPlayback,
    currentEpisodeRef,
    flushDirtyPlayback,
    loadQueue,
    playbackTargetKey,
    playingRef,
    probeConnection,
    reloadQueue,
  ]);

  useEffect(() => {
    const syncVisiblePlaybackState = (event: Event) => {
      try {
        if (
          event.type === "pageshow" &&
          !(event as PageTransitionEvent).persisted
        ) {
          return;
        }

        if (document.visibilityState !== "visible") {
          return;
        }

        void loadPlaybackSettings().catch((error) => {
          console.error("Failed to load playback settings on sync:", error);
        });

        if (playingRef.current) {
          void probeConnection();
          return;
        }

        if (dirtyPlaybackRef.current.size > 0) {
          void (async () => {
            const flushed = await flushDirtyPlayback();
            if (flushed && isMountedRef.current) {
              await loadQueue();
            }
          })();
          return;
        }

        void loadQueue().catch((error) => {
          console.error("Failed to load queue on sync:", error);
        });
      } catch (error) {
        console.error("Error during syncVisiblePlaybackState:", error);
      }
    };

    window.addEventListener("focus", syncVisiblePlaybackState);
    window.addEventListener("pageshow", syncVisiblePlaybackState);
    window.addEventListener("online", syncVisiblePlaybackState);
    document.addEventListener("visibilitychange", syncVisiblePlaybackState);

    return () => {
      window.removeEventListener("focus", syncVisiblePlaybackState);
      window.removeEventListener("pageshow", syncVisiblePlaybackState);
      window.removeEventListener("online", syncVisiblePlaybackState);
      document.removeEventListener("visibilitychange", syncVisiblePlaybackState);
    };
  }, [flushDirtyPlayback, loadPlaybackSettings, loadQueue, playingRef, probeConnection]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      void loadQueue();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [loadQueue]);

  useEffect(() => {
    void loadPlaybackSettings();
  }, [loadPlaybackSettings]);

  useEffect(() => {
    if (!playing || !currentItemKey) return;

    const intervalId = window.setInterval(() => {
      if (audioRef.current) {
        void commitPlayback(audioRef.current.currentTime);
      }
    }, 15000);

    return () => window.clearInterval(intervalId);
  }, [audioRef, commitPlayback, currentItemKey, playing]);

  useEffect(() => {
    const flushPlaybackState = (event?: Event) => {
      if (event?.type === "visibilitychange" && document.visibilityState !== "hidden") {
        return;
      }
      const audio = audioRef.current;
      if (!playingRef.current && (!audio || audio.currentTime === 0)) {
        return;
      }
      commitCurrentPlayback({ beacon: true });
    };

    window.addEventListener("pagehide", flushPlaybackState);
    document.addEventListener("visibilitychange", flushPlaybackState);

    return () => {
      window.removeEventListener("pagehide", flushPlaybackState);
      document.removeEventListener("visibilitychange", flushPlaybackState);
    };
  }, [audioRef, commitCurrentPlayback, playingRef]);

  return {
    syncError,
    clearSyncError,
    retrySync,
    commitPlayback,
    commitCurrentPlayback,
    allowPlaybackProgress,
    commitActivePlayback,
    refreshPlaybackState,
    loadQueue,
    reloadQueue,
  };
}
