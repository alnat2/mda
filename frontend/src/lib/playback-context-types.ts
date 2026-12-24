import type { Dispatch, SetStateAction } from "react";

import type { PlaybackSpeedLabel } from "@/components/mda/playback";
import type { AudiobookTrack, PlaybackQueueEpisode } from "./api";

export type QueueEpisode = PlaybackQueueEpisode;

export type PlaybackContextType = {
  queue: QueueEpisode[];
  currentEpisode: QueueEpisode | null;
  playing: boolean;
  playbackError: string | null;
  syncError: string | null;
  positionSeconds: number;
  durationSeconds: number;
  speedLabel: PlaybackSpeedLabel;
  loading: boolean;
  setSpeedLabel: (label: PlaybackSpeedLabel) => void;
  clearPlaybackError: () => void;
  clearSyncError: () => void;
  playToggle: () => void;
  playEpisode: (episodeId: number) => void;
  playQueueItem: (item: QueueEpisode) => void;
  playAudiobookTrack: (audiobookId: number, track: AudiobookTrack) => Promise<void>;
  seekTo: (positionSeconds: number) => void;
  seekForward: () => void;
  seekBackward: () => void;
  reloadQueue: () => Promise<void>;
  retrySync: () => Promise<void>;
  retryPlayback?: () => Promise<void>;
  updateQueue: Dispatch<SetStateAction<QueueEpisode[]>>;
};

export type PlaybackStateContextType = Omit<
  PlaybackContextType,
  | "positionSeconds"
  | "durationSeconds"
  | "setSpeedLabel"
  | "clearPlaybackError"
  | "clearSyncError"
  | "playToggle"
  | "playEpisode"
  | "playQueueItem"
  | "playAudiobookTrack"
  | "seekTo"
  | "seekForward"
  | "seekBackward"
  | "reloadQueue"
  | "retrySync"
  | "retryPlayback"
  | "updateQueue"
>;

export type PlaybackProgressContextType = Pick<
  PlaybackContextType,
  "positionSeconds" | "durationSeconds"
>;

export type PlaybackDispatchContextType = Pick<
  PlaybackContextType,
  | "setSpeedLabel"
  | "clearPlaybackError"
  | "clearSyncError"
  | "playToggle"
  | "playEpisode"
  | "playQueueItem"
  | "playAudiobookTrack"
  | "seekTo"
  | "seekForward"
  | "seekBackward"
  | "reloadQueue"
  | "retrySync"
  | "retryPlayback"
  | "updateQueue"
>;
