import { useEffect, useSyncExternalStore } from "react";

let openModalCount = 0;
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getHasOpenModal(): boolean {
  return openModalCount > 0;
}

/**
 * Registers an open modal while the caller is mounted so global overlays like
 * the floating mini-player stay hidden behind or during modal presentations.
 */
export function useRegisterOpenModal(active = true): void {
  useEffect(() => {
    if (!active) {
      return;
    }

    openModalCount += 1;
    notifyListeners();

    return () => {
      openModalCount = Math.max(0, openModalCount - 1);
      notifyListeners();
    };
  }, [active]);
}

export function useHasOpenModal(): boolean {
  return useSyncExternalStore(subscribe, getHasOpenModal, () => false);
}
