export const PLAYBACK_SYNC_TIMEOUT_MS = 5000;
export const PLAYBACK_SYNC_ERROR_MESSAGE =
  "No connection to server. Playback progress may not be synced.";

export function createTimeoutError(
  message = "Playback sync request timed out"
): Error {
  const error = new Error(message);
  error.name = "TimeoutError";
  return error;
}

export function isConnectivityError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const name = (error as { name?: string }).name;
  // HTTP responses (401, 4xx, 5xx) are not connectivity failures.
  if (name === "ApiError") {
    return false;
  }
  if (name === "TimeoutError") {
    return true;
  }
  if (name === "AbortError") {
    return false;
  }
  if (error instanceof TypeError) {
    return true;
  }
  const message = (error as { message?: string }).message ?? "";
  return (
    message.includes("Failed to fetch") ||
    message.includes("Load failed") ||
    message.includes("NetworkError") ||
    message.includes("ECONNREFUSED") ||
    message.includes("ETIMEDOUT")
  );
}

export async function withPlaybackSyncTimeout<T>(
  run: (signal: AbortSignal) => Promise<T>,
  options: number | { timeoutMs?: number; signal?: AbortSignal } = {}
): Promise<T> {
  const timeoutMs =
    typeof options === "number"
      ? options
      : (options.timeoutMs ?? PLAYBACK_SYNC_TIMEOUT_MS);
  const parentSignal = typeof options === "number" ? undefined : options.signal;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onParentAbort = () => {
    controller.abort();
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      controller.abort();
    } else {
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
  }

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Reject with TimeoutError before aborting so AbortError cannot win the race.
      reject(createTimeoutError());
      controller.abort();
    }, timeoutMs);
  });

  try {
    const requestPromise = run(controller.signal);
    requestPromise.catch(() => {
      // Prevent unhandled rejection when timeout wins the race.
    });
    return await Promise.race([requestPromise, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (parentSignal) {
      parentSignal.removeEventListener("abort", onParentAbort);
    }
  }
}
