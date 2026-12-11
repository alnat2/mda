import { useSyncExternalStore } from "react";

const MINI_PLAYER_STORAGE_KEY = "mda.useMiniPlayer";
const MINI_PLAYER_CHANGE_EVENT = "mda:mini-player-setting-change";

function readMiniPlayerEnabled(): boolean {
  if (typeof window === "undefined") {
    return true;
  }

  try {
    const stored = window.localStorage?.getItem(MINI_PLAYER_STORAGE_KEY);
    if (stored === "false") {
      return false;
    }
    if (stored === "true") {
      return true;
    }
  } catch {
    // Fall back to enabled when storage is unavailable.
  }

  return true;
}

export function getMiniPlayerEnabled(): boolean {
  return readMiniPlayerEnabled();
}

export function setMiniPlayerEnabled(enabled: boolean): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage?.setItem(
      MINI_PLAYER_STORAGE_KEY,
      enabled ? "true" : "false"
    );
  } catch {
    // Ignore storage write errors in restricted browser contexts.
  }

  window.dispatchEvent(new Event(MINI_PLAYER_CHANGE_EVENT));
}

function subscribe(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MINI_PLAYER_STORAGE_KEY) {
      callback();
    }
  };

  window.addEventListener(MINI_PLAYER_CHANGE_EVENT, callback);
  window.addEventListener("storage", handleStorage);

  return () => {
    window.removeEventListener(MINI_PLAYER_CHANGE_EVENT, callback);
    window.removeEventListener("storage", handleStorage);
  };
}

export function useMiniPlayerEnabled(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(
    subscribe,
    readMiniPlayerEnabled,
    () => true
  );

  return [enabled, setMiniPlayerEnabled];
}
