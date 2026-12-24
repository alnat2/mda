import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, type AuthSession } from "@/lib/api";
import { setMiniPlayerEnabled } from "@/lib/mini-player-setting";
import { ErrorBanner, ScreenBannerStack } from "@/screens/screen-states";

import App from "./App";

vi.mock("@/screens/auth-screens", () => ({
  SetupScreen: () => <div>Setup screen</div>,
  LoginScreen: () => <div>Login screen</div>,
}));

vi.mock("@/screens/subscriptions-screen", () => ({
  SubscriptionsScreen: () => <div>Subscriptions screen content</div>,
}));

vi.mock("@/screens/home-screen", () => ({
  HomeScreen: () => <div>Home screen content</div>,
}));

vi.mock("@/screens/settings-screen", () => ({
  SettingsScreen: () => (
    <div>
      Settings screen content
      <ScreenBannerStack>
        <ErrorBanner>Failed to update proxy</ErrorBanner>
      </ScreenBannerStack>
    </div>
  ),
}));

vi.mock("@/screens/audiobooks-screen", () => ({
  AudiobooksScreen: () => <div>Audiobooks screen content</div>,
}));

const playbackMockState = {
  currentEpisode: null as { id: number; title: string } | null,
  playing: false,
  playbackError: null as string | null,
  syncError: null as string | null,
  loading: false,
  reloadQueue: vi.fn(),
  retrySync: vi.fn(),
  retryPlayback: vi.fn(),
  playToggle: vi.fn(),
  seekBackward: vi.fn(),
  seekForward: vi.fn(),
  clearPlaybackError: vi.fn(),
  clearSyncError: vi.fn(),
};

vi.mock("@/lib/playback-context", async () => {
  const { createContext, useContext } = await import("react");
  const PlaybackStateTestContext = createContext<{
    queue: unknown[];
    currentEpisode: typeof playbackMockState.currentEpisode;
    playing: boolean;
    playbackError: string | null;
    syncError: string | null;
    speedLabel: string;
    loading: boolean;
  } | null>(null);
  const PlaybackDispatchTestContext = createContext<{
    reloadQueue: typeof playbackMockState.reloadQueue;
    retrySync: typeof playbackMockState.retrySync;
    retryPlayback: typeof playbackMockState.retryPlayback;
    playToggle: typeof playbackMockState.playToggle;
    seekBackward: typeof playbackMockState.seekBackward;
    seekForward: typeof playbackMockState.seekForward;
    clearPlaybackError: typeof playbackMockState.clearPlaybackError;
    clearSyncError: typeof playbackMockState.clearSyncError;
  } | null>(null);

  return {
    PlaybackProvider: ({ children }: { children: React.ReactNode }) => (
      <PlaybackStateTestContext.Provider
        value={{
          queue: playbackMockState.currentEpisode ? [playbackMockState.currentEpisode] : [],
          currentEpisode: playbackMockState.currentEpisode,
          playing: playbackMockState.playing,
          playbackError: playbackMockState.playbackError,
          syncError: playbackMockState.syncError,
          speedLabel: "Speed 1.3x",
          loading: playbackMockState.loading,
        }}
      >
        <PlaybackDispatchTestContext.Provider
          value={{
            reloadQueue: playbackMockState.reloadQueue,
            retrySync: playbackMockState.retrySync,
            retryPlayback: playbackMockState.retryPlayback,
            playToggle: playbackMockState.playToggle,
            seekBackward: playbackMockState.seekBackward,
            seekForward: playbackMockState.seekForward,
            clearPlaybackError: playbackMockState.clearPlaybackError,
            clearSyncError: playbackMockState.clearSyncError,
          }}
        >
          {children}
        </PlaybackDispatchTestContext.Provider>
      </PlaybackStateTestContext.Provider>
    ),
    usePlaybackState: () => {
      const context = useContext(PlaybackStateTestContext);
      if (!context) {
        throw new Error(
          "usePlaybackState must be used within PlaybackProvider"
        );
      }
      return context;
    },
    usePlaybackDispatch: () => {
      const context = useContext(PlaybackDispatchTestContext);
      if (!context) {
        throw new Error(
          "usePlaybackDispatch must be used within PlaybackProvider"
        );
      }
      return context;
    },
  };
});

describe("App persistent layout navigation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.history.replaceState({}, "", "/subscriptions");
    playbackMockState.currentEpisode = null;
    playbackMockState.playing = false;
    playbackMockState.playbackError = null;
    playbackMockState.syncError = null;
    playbackMockState.loading = false;
    playbackMockState.reloadQueue = vi.fn();
    playbackMockState.retrySync = vi.fn();
    playbackMockState.retryPlayback = vi.fn();
    playbackMockState.playToggle = vi.fn();
    playbackMockState.seekBackward = vi.fn();
    playbackMockState.seekForward = vi.fn();
    playbackMockState.clearPlaybackError = vi.fn();
    playbackMockState.clearSyncError = vi.fn();
  });

  function mockSession(session: AuthSession) {
    vi.spyOn(api.auth, "session").mockResolvedValue(session);
  }

  it("renders desktop TopNav and mobile BottomNav for authenticated users", async () => {
    mockSession({
      authenticated: true,
      user: { id: 1, username: "qa" },
      setupRequired: false,
    });

    render(<App />);

    expect(await screen.findByText("Subscriptions screen content")).toBeInTheDocument();

    const navs = screen.getAllByRole("navigation", { name: "Primary navigation" });
    expect(navs).toHaveLength(2);

    const mobileBottomNav = navs.find((nav) => nav.classList.contains("md:hidden"));
    expect(mobileBottomNav).toBeDefined();
    expect(mobileBottomNav).toHaveClass("fixed", "bottom-0");

    // Verify nav links inside mobile BottomNav
    const playerLink = mobileBottomNav?.querySelector('a[href="/home"]');
    expect(playerLink).toBeInTheDocument();
    expect(playerLink).toHaveTextContent("Player");

    const podcastsLink = mobileBottomNav?.querySelector('a[href="/subscriptions"]');
    expect(podcastsLink).toBeInTheDocument();
    expect(podcastsLink).toHaveTextContent("Podcasts");

    const abooksLink = mobileBottomNav?.querySelector('a[href="/audiobooks"]');
    expect(abooksLink).toBeInTheDocument();
    expect(abooksLink).toHaveTextContent("Abooks");

    const settingsLink = mobileBottomNav?.querySelector('a[href="/settings"]');
    expect(settingsLink).toBeInTheDocument();
    expect(settingsLink).toHaveTextContent("Settings");

    // Podcasts tab is active on /subscriptions
    expect(podcastsLink?.querySelector(".text-primary")).toBeInTheDocument();

    // Verify desktop TopNav active state
    const desktopNav = navs.find((nav) => !nav.classList.contains("md:hidden"));
    expect(desktopNav).toBeDefined();
    const activeDesktopBtn = desktopNav?.querySelector('a[href="/subscriptions"]');
    expect(activeDesktopBtn).toHaveClass("font-semibold");
  });

  it("shows floating mini-player on non-Player routes when a playable item exists and hides it on /home", async () => {
    const user = userEvent.setup();
    playbackMockState.currentEpisode = { id: 55, title: "Episode 1" };
    mockSession({
      authenticated: true,
      user: { id: 1, username: "qa" },
      setupRequired: false,
    });

    render(<App />);

    expect(await screen.findByText("Subscriptions screen content")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Mini player" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Go back 15 seconds" }));
    await user.click(screen.getByRole("button", { name: "Play" }));
    await user.click(screen.getByRole("button", { name: "Go forward 30 seconds" }));

    expect(playbackMockState.seekBackward).toHaveBeenCalledTimes(1);
    expect(playbackMockState.playToggle).toHaveBeenCalledTimes(1);
    expect(playbackMockState.seekForward).toHaveBeenCalledTimes(1);

    const desktopPlayerLink = screen
      .getAllByRole("link", { name: "Player" })
      .find((link) => !link.closest("nav")?.classList.contains("md:hidden"));
    expect(desktopPlayerLink).toBeDefined();
    await user.click(desktopPlayerLink!);

    expect(await screen.findByText("Home screen content")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Mini player" })).not.toBeInTheDocument();
  });

  it("hides mini-player when queue is empty, setting is disabled, or a modal is open", async () => {
    const user = userEvent.setup();
    mockSession({
      authenticated: true,
      user: { id: 1, username: "qa" },
      setupRequired: false,
    });

    const { rerender } = render(<App />);
    expect(await screen.findByText("Subscriptions screen content")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Mini player" })).not.toBeInTheDocument();

    playbackMockState.currentEpisode = { id: 55, title: "Episode 1" };
    rerender(<App />);
    expect(screen.getByRole("region", { name: "Mini player" })).toBeInTheDocument();

    setMiniPlayerEnabled(false);
    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "Mini player" })).not.toBeInTheDocument();
    });

    setMiniPlayerEnabled(true);
    expect(await screen.findByRole("region", { name: "Mini player" })).toBeInTheDocument();

    const [addButton] = screen.getAllByRole("button", { name: "Add" });
    expect(addButton).toBeDefined();
    await user.click(addButton!);
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Mini player" })).not.toBeInTheDocument();
  });

  it("shows playbackError banner on non-Player routes, retries playback, and stacks without overlapping screen banners", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/settings");
    playbackMockState.currentEpisode = { id: 55, title: "Episode 1" };
    playbackMockState.playbackError = "Audio source unavailable";
    mockSession({
      authenticated: true,
      user: { id: 1, username: "qa" },
      setupRequired: false,
    });

    const { container } = render(<App />);

    expect(await screen.findByText("Settings screen content")).toBeInTheDocument();

    const fixedHosts = container.querySelectorAll('[data-slot="screen-banner-host"]');
    expect(fixedHosts).toHaveLength(1);
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(fixedHosts[0]).toContainElement(alerts[0]!);
    expect(fixedHosts[0]).toContainElement(alerts[1]!);
    expect(alerts[0]).toHaveTextContent("Audio source unavailable");
    expect(alerts[1]).toHaveTextContent("Failed to update proxy");

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(playbackMockState.clearPlaybackError).toHaveBeenCalledTimes(1);
    expect(playbackMockState.retryPlayback).toHaveBeenCalledTimes(1);
  });

  it("shows syncError banner globally, suppresses it while playbackError is active, and retries via retrySync", async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, "", "/settings");
    playbackMockState.currentEpisode = { id: 55, title: "Episode 1" };
    playbackMockState.syncError =
      "No connection to server. Playback progress may not be synced.";
    playbackMockState.playbackError = "Audio source unavailable";
    mockSession({
      authenticated: true,
      user: { id: 1, username: "qa" },
      setupRequired: false,
    });

    const { rerender } = render(<App />);

    expect(await screen.findByText("Settings screen content")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "No connection to server. Playback progress may not be synced."
      )
    ).not.toBeInTheDocument();

    playbackMockState.playbackError = null;
    rerender(<App />);

    expect(
      await screen.findByText(
        "No connection to server. Playback progress may not be synced."
      )
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(playbackMockState.retrySync).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Dismiss error" }));
    expect(playbackMockState.clearSyncError).toHaveBeenCalledTimes(1);
  });

  it("shows syncError banner on /home and returns after playbackError clears", async () => {
    window.history.replaceState({}, "", "/home");
    playbackMockState.currentEpisode = { id: 55, title: "Episode 1" };
    playbackMockState.syncError =
      "No connection to server. Playback progress may not be synced.";
    playbackMockState.playbackError = "Audio source unavailable";
    mockSession({
      authenticated: true,
      user: { id: 1, username: "qa" },
      setupRequired: false,
    });

    const { rerender } = render(<App />);

    expect(await screen.findByText("Home screen content")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "No connection to server. Playback progress may not be synced."
      )
    ).not.toBeInTheDocument();

    playbackMockState.playbackError = null;
    rerender(<App />);

    expect(
      await screen.findByText(
        "No connection to server. Playback progress may not be synced."
      )
    ).toBeInTheDocument();
  });
});
