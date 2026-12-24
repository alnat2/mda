import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { ThemeProvider, useTheme } from "next-themes";
import { Outlet, Navigate, Route, Routes } from "react-router-dom";
import { BrowserRouter, useLocation } from "react-router-dom";

import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AppShell,
  AppShellContext,
  AuthShell,
  MiniPlayer,
  getActiveNavItem,
} from "@/components/mda";
import { AddPodcastModal, type AddPodcastModalMode } from "@/screens/add-podcast-modal";
import { ErrorBanner, ScreenBannerHost } from "@/screens/screen-states";
import { ScreenErrorBoundary } from "@/components/screen-error-boundary";
import {
  subscribeToUnauthorized,
  type AuthSession,
} from "@/lib/api";
import {
  fetchSessionWithTimeout,
  isTransientSessionError,
  sleepWithSignal,
  SESSION_RETRY_CONFIG,
} from "@/lib/session-recovery";
import { useLatestRequest } from "@/lib/use-latest-request";
import { useMiniPlayerEnabled } from "@/lib/mini-player-setting";
import { useHasOpenModal } from "@/lib/modal-presence";
import {
  PlaybackProvider,
  usePlaybackDispatch,
  usePlaybackState,
} from "@/lib/playback-context";
import { prefetchAllRoutes, prefetchRoute } from "@/lib/route-prefetch";
import { clearCachedAudiobooks, clearCachedSettings } from "@/lib/screen-cache";
import { SubscriptionsCacheProvider } from "@/lib/subscriptions-cache-provider";
import { lazyWithRetry } from "@/lib/lazy-retry";

const SetupScreen = lazyWithRetry(async () => {
  const module = await import("@/screens/auth-screens");
  return { default: module.SetupScreen };
});

const LoginScreen = lazyWithRetry(async () => {
  const module = await import("@/screens/auth-screens");
  return { default: module.LoginScreen };
});

const ComponentPreview = lazyWithRetry(async () => {
  const module = await import("@/screens/component-preview");
  return { default: module.ComponentPreview };
});

const HomeScreen = lazyWithRetry(async () => {
  const module = await import("@/screens/home-screen");
  return { default: module.HomeScreen };
});

const SettingsScreen = lazyWithRetry(async () => {
  const module = await import("@/screens/settings-screen");
  return { default: module.SettingsScreen };
});

const SubscriptionsScreen = lazyWithRetry(async () => {
  const module = await import("@/screens/subscriptions-screen");
  return { default: module.SubscriptionsScreen };
});

const AudiobooksScreen = lazyWithRetry(async () => {
  const module = await import("@/screens/audiobooks-screen");
  return { default: module.AudiobooksScreen };
});

function LoadingScreen() {
  return (
    <AuthShell headline="Loading mda">
      <div
        className="text-sm leading-5 text-muted-foreground"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        Checking session
      </div>
    </AuthShell>
  );
}

function SessionErrorScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <AuthShell headline="mda is not reachable">
      <div role="alert" aria-atomic="true">
        <span className="sr-only">mda is not reachable.</span>
        <button
          className="rounded-lg bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
          type="button"
          onClick={onRetry}
        >
          Retry
        </button>
      </div>
    </AuthShell>
  );
}

function ProtectedRoute({
  authenticated,
  setupRequired,
  children,
}: {
  authenticated: boolean;
  setupRequired: boolean;
  children: ReactNode;
}) {
  if (setupRequired) {
    return <Navigate to="/setup" replace />;
  }

  if (!authenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
}

function RouteTransition({
  children,
}: {
  children: ReactNode;
  routeKey?: string;
}) {
  return <div className="h-full min-h-0">{children}</div>;
}

function ScreenLoadingFallback() {
  return (
    <div
      className="flex h-full w-full items-center justify-center p-8 text-sm text-muted-foreground"
      role="status"
      aria-live="polite"
    >
      Loading...
    </div>
  );
}

function PublicLayout() {
  const location = useLocation();
  return (
    <RouteTransition routeKey={location.pathname}>
      <Suspense fallback={<ScreenLoadingFallback />}>
        <Outlet />
      </Suspense>
    </RouteTransition>
  );
}

function AuthenticatedAppLayout() {
  const location = useLocation();
  const activeNavItem = getActiveNavItem(location.pathname);
  const onAddHandlerRef = useRef<(() => void) | undefined>(undefined);
  const [addModalMode, setAddModalMode] = useState<AddPodcastModalMode>(null);
  const [miniPlayerEnabled] = useMiniPlayerEnabled();
  const hasOpenModal = useHasOpenModal();
  const { currentEpisode, loading, playing, playbackError, syncError } =
    usePlaybackState();
  const {
    reloadQueue,
    retrySync,
    retryPlayback,
    playToggle,
    seekBackward,
    seekForward,
    clearPlaybackError,
    clearSyncError,
  } = usePlaybackDispatch();

  const setOnAddPodcast = useCallback((handler: (() => void) | undefined) => {
    onAddHandlerRef.current = handler;
  }, []);

  const handleAdd = useCallback(() => {
    if (onAddHandlerRef.current) {
      onAddHandlerRef.current();
    } else {
      setAddModalMode("rss");
    }
  }, []);

  const shellContextValue = useMemo(
    () => ({
      insideAppShell: true,
      setOnAddPodcast,
    }),
    [setOnAddPodcast]
  );

  const isSubscriptions = location.pathname.startsWith("/subscriptions");
  const isPlayerRoute = location.pathname === "/home" || location.pathname === "/";
  const showMiniPlayer =
    miniPlayerEnabled &&
    !isPlayerRoute &&
    !loading &&
    currentEpisode !== null &&
    !hasOpenModal &&
    addModalMode === null;

  const playbackBanner =
    !isPlayerRoute && playbackError ? (
      <ErrorBanner
        onClose={clearPlaybackError}
        onRetry={() => {
          clearPlaybackError();
          void (retryPlayback ?? reloadQueue)();
        }}
      >
        {playbackError}
      </ErrorBanner>
    ) : null;

  const syncBanner =
    syncError && !playbackError ? (
      <ErrorBanner
        onClose={clearSyncError}
        onRetry={() => {
          void retrySync();
        }}
      >
        {syncError}
      </ErrorBanner>
    ) : null;

  const globalBanners =
    playbackBanner || syncBanner ? (
      <>
        {playbackBanner}
        {syncBanner}
      </>
    ) : null;

  return (
    <ScreenBannerHost banners={globalBanners}>
      <AppShell
        activeNavItem={activeNavItem}
        className={isSubscriptions ? "px-0 md:px-6 xl:px-20" : undefined}
        mainClassName="xl:max-w-[1280px]"
        pageHeaderVisible={false}
        onAddPodcast={handleAdd}
      >
        <AppShellContext.Provider value={shellContextValue}>
          <RouteTransition routeKey={location.pathname}>
            <Suspense fallback={<ScreenLoadingFallback />}>
              <Outlet />
            </Suspense>
          </RouteTransition>
        </AppShellContext.Provider>
      </AppShell>
      {showMiniPlayer ? (
        <MiniPlayer
          className="fixed bottom-[calc(69px+env(safe-area-inset-bottom))] left-1/2 z-30 -translate-x-1/2 md:bottom-[54px]"
          playing={playing}
          onPlay={() => void playToggle()}
          onBack={() => void seekBackward()}
          onForward={() => void seekForward()}
        />
      ) : null}
      <AddPodcastModal
        mode={addModalMode}
        onClose={() => setAddModalMode(null)}
        onModeChange={setAddModalMode}
        onComplete={() => {
          void reloadQueue();
        }}
      />
    </ScreenBannerHost>
  );
}

function AppRoutes() {
  const location = useLocation();
  const [session, setSession] = useState<AuthSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const sessionRequests = useLatestRequest();
  const passiveSessionRefreshRef = useRef<Promise<void> | null>(null);
  const activeAbortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      activeAbortControllerRef.current?.abort();
    };
  }, []);

  const loadSession = useCallback(
    async (options: { background?: boolean } = {}) => {
      const isBackground = options.background ?? false;
      const requestGeneration = sessionRequests.beginRequest();

      activeAbortControllerRef.current?.abort();
      const abortController = new AbortController();
      activeAbortControllerRef.current = abortController;

      if (!isBackground) {
        setLoading(true);
        setSessionError(false);
      }

      const config = isBackground
        ? SESSION_RETRY_CONFIG.background
        : SESSION_RETRY_CONFIG.foreground;

      let attempt = 0;

      while (attempt < config.maxAttempts) {
        if (
          !sessionRequests.isLatestRequest(requestGeneration) ||
          abortController.signal.aborted
        ) {
          return;
        }

        try {
          const nextSession = await fetchSessionWithTimeout(
            config.timeoutMs,
            abortController.signal
          );

          if (
            sessionRequests.isLatestRequest(requestGeneration) &&
            !abortController.signal.aborted
          ) {
            if (!nextSession.authenticated) {
              clearCachedSettings();
              clearCachedAudiobooks();
            }
            setSession(nextSession);
            setSessionError(false);
            if (!isBackground) {
              setLoading(false);
            }
          }
          return;
        } catch (error) {
          attempt++;

          if (
            !sessionRequests.isLatestRequest(requestGeneration) ||
            abortController.signal.aborted
          ) {
            return;
          }

          if (attempt < config.maxAttempts && isTransientSessionError(error)) {
            const delayMs = config.backoffDelays[attempt - 1] ?? 800;
            await sleepWithSignal(delayMs, abortController.signal);
            continue;
          }

          console.error("Session loading failed after retries:", error);
          break;
        }
      }

      if (
        sessionRequests.isLatestRequest(requestGeneration) &&
        !abortController.signal.aborted
      ) {
        if (!isBackground) {
          setSessionError(true);
          setLoading(false);
        }
      }
    },
    [sessionRequests]
  );

  const refreshSessionOnce = useCallback(() => {
    if (passiveSessionRefreshRef.current) {
      return;
    }

    const refresh = loadSession({ background: true });
    passiveSessionRefreshRef.current = refresh;
    void refresh.finally(() => {
      if (passiveSessionRefreshRef.current === refresh) {
        passiveSessionRefreshRef.current = null;
      }
    });
  }, [loadSession]);

  useEffect(() => {
    prefetchRoute(
      window.location.pathname === "/"
        ? "/home"
        : window.location.pathname
    );
    prefetchAllRoutes();
    void loadSession();
  }, [loadSession]);

  useEffect(
    () =>
      subscribeToUnauthorized(() => {
        clearCachedSettings();
        clearCachedAudiobooks();
        refreshSessionOnce();
      }),
    [refreshSessionOnce]
  );

  useEffect(() => {
    if (!session?.authenticated) {
      return;
    }

    const refreshVisibleSession = () => {
      try {
        refreshSessionOnce();
      } catch (error) {
        console.error("Failed to refresh session on focus", error);
      }
    };
    const refreshRestoredSession = (event: PageTransitionEvent) => {
      try {
        if (event.persisted) {
          refreshSessionOnce();
        }
      } catch (error) {
        console.error("Failed to refresh session on pageshow", error);
      }
    };
    const refreshForegroundSession = () => {
      try {
        if (document.visibilityState === "visible") {
          refreshSessionOnce();
        }
      } catch (error) {
        console.error("Failed to refresh session on visibilitychange", error);
      }
    };

    window.addEventListener("focus", refreshVisibleSession);
    window.addEventListener("pageshow", refreshRestoredSession);
    document.addEventListener("visibilitychange", refreshForegroundSession);

    return () => {
      window.removeEventListener("focus", refreshVisibleSession);
      window.removeEventListener("pageshow", refreshRestoredSession);
      document.removeEventListener(
        "visibilitychange",
        refreshForegroundSession
      );
    };
  }, [refreshSessionOnce, session?.authenticated]);

  useEffect(() => {
    const handleOnline = () => {
      if (sessionError) {
        void loadSession({ background: false });
      }
    };

    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, [loadSession, sessionError]);

  if (location.pathname === "/component-preview") {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <Routes>
          <Route path="/component-preview" element={<ComponentPreview />} />
        </Routes>
      </Suspense>
    );
  }

  if (loading) {
    return <LoadingScreen />;
  }

  if (sessionError || !session) {
    return <SessionErrorScreen onRetry={() => void loadSession()} />;
  }

  const authenticated = session.authenticated;
  const setupRequired = session.setupRequired;
  const authenticatedHome = authenticated ? "/home" : "/login";

  const routes = (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route
          path="/"
          element={
            <Navigate
              to={setupRequired ? "/setup" : authenticatedHome}
              replace
            />
          }
        />
        <Route
          path="/setup"
          element={
            setupRequired ? (
              <SetupScreen onAuthenticated={loadSession} />
            ) : (
              <Navigate to={authenticatedHome} replace />
            )
          }
        />
        <Route
          path="/login"
          element={
            setupRequired ? (
              <Navigate to="/setup" replace />
            ) : authenticated ? (
              <Navigate to="/home" replace />
            ) : (
              <LoginScreen onAuthenticated={loadSession} />
            )
          }
        />
      </Route>
      <Route
        element={
          <ProtectedRoute
            authenticated={authenticated}
            setupRequired={setupRequired}
          >
            <PlaybackProvider>
              <SubscriptionsCacheProvider>
                <AuthenticatedAppLayout />
              </SubscriptionsCacheProvider>
            </PlaybackProvider>
          </ProtectedRoute>
        }
      >
        <Route
          path="/subscriptions"
          element={
            <ScreenErrorBoundary
              activeNavItem="Subscriptions"
              resetKey={location.pathname}
              screenName="Subscriptions"
            >
              <SubscriptionsScreen />
            </ScreenErrorBoundary>
          }
        />
        <Route
          path="/home"
          element={
            <ScreenErrorBoundary
              activeNavItem="Player"
              resetKey={location.pathname}
              screenName="Player"
            >
              <HomeScreen />
            </ScreenErrorBoundary>
          }
        />
        <Route
          path="/audiobooks"
          element={
            <ScreenErrorBoundary
              activeNavItem="Abooks"
              resetKey={location.pathname}
              screenName="Audiobooks"
            >
              <AudiobooksScreen onSessionChange={loadSession} />
            </ScreenErrorBoundary>
          }
        />
        <Route path="/abooks" element={<Navigate to="/audiobooks" replace />} />
        <Route
          path="/settings"
          element={
            <ScreenErrorBoundary
              activeNavItem="Settings"
              resetKey={location.pathname}
              screenName="Settings"
            >
              <SettingsScreen onSessionChange={loadSession} />
            </ScreenErrorBoundary>
          }
        />
      </Route>
      <Route
        path="*"
        element={
          <Navigate
            to={setupRequired ? "/setup" : authenticatedHome}
            replace
          />
        }
      />
    </Routes>
  );

  return <Suspense fallback={<LoadingScreen />}>{routes}</Suspense>;
}

function ThemeFaviconSync() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    if (
      typeof document === "undefined" ||
      (resolvedTheme !== "light" && resolvedTheme !== "dark")
    ) {
      return;
    }

    const faviconHref =
      resolvedTheme === "dark" ? "/favicon-dark.svg" : "/favicon-light.svg";
    const faviconLink =
      document.querySelector<HTMLLinkElement>("link#app-favicon");
    if (faviconLink && faviconLink.getAttribute("href") !== faviconHref) {
      faviconLink.setAttribute("href", faviconHref);
    }

    const themeColor = resolvedTheme === "dark" ? "#1c1f24" : "#ffffff";
    document
      .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
      .forEach((meta) => {
        if (meta.getAttribute("content") !== themeColor) {
          meta.setAttribute("content", themeColor);
        }
      });
  }, [resolvedTheme]);

  return null;
}

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <ThemeFaviconSync />
      <TooltipProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  );
}
