import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { expectNoA11yViolations } from "@/test/axe";

import {
  CenterLoadingState,
  ErrorBanner,
  ListLoadingState,
  NotificationBanner,
  ScreenBannerHost,
  ScreenBannerStack,
  UndoBanner,
} from "./screen-states";

describe("screen state helpers", () => {
  it("renders error banner content, opaque card surface, retry action, and dismisses it", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onRetry = vi.fn();

    render(
      <ErrorBanner onClose={onClose} onRetry={onRetry}>
        Failed to update episode
      </ErrorBanner>
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveClass(
      "bg-card",
      "border-destructive",
      "text-card-foreground",
      "rounded-[16px]",
      "p-4"
    );
    expect(alert).not.toHaveClass("text-destructive");
    expect(alert).toHaveTextContent("Failed to update episode");
    expect(alert).toHaveAttribute("aria-atomic", "true");

    const retryButton = screen.getByRole("button", { name: "Retry" });
    expect(retryButton).toHaveAttribute("data-variant", "default");
    expect(retryButton).toHaveClass("bg-primary", "text-primary-foreground");
    await user.click(retryButton);
    expect(onRetry).toHaveBeenCalledTimes(1);

    const closeButton = screen.getByRole("button", { name: "Dismiss error" });
    expect(closeButton).toHaveClass(
      "size-11",
      "rounded-[10px]",
      "bg-background",
      "text-primary"
    );
    await user.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("stacks action below text on mobile and keeps one row on desktop when action and dismiss are both shown", () => {
    render(
      <ErrorBanner onClose={vi.fn()} onRetry={vi.fn()}>
        Refresh failed
      </ErrorBanner>
    );

    const alert = screen.getByRole("alert");
    const wrapper = alert.firstElementChild;
    expect(wrapper).toHaveClass(
      "flex-col",
      "items-start",
      "gap-3",
      "md:flex-row",
      "md:items-center",
      "md:gap-4"
    );
  });

  it("keeps error banner text and action in a single row when dismiss is omitted", () => {
    render(<ErrorBanner onRetry={vi.fn()}>Refresh failed</ErrorBanner>);

    const alert = screen.getByRole("alert");
    const wrapper = alert.firstElementChild;
    expect(wrapper).toHaveClass("flex-row", "items-center", "gap-4");
    expect(wrapper).not.toHaveClass("flex-col");
  });

  it("renders error banner with dismiss only in a single row without an action button", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<ErrorBanner onClose={onClose}>Failed to update proxy</ErrorBanner>);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveClass("border-destructive", "bg-card", "text-card-foreground");
    expect(alert.firstElementChild).toHaveClass("flex-row", "items-center", "gap-4");
    expect(alert.firstElementChild).not.toHaveClass("flex-col");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();

    const closeButton = screen.getByRole("button", { name: "Dismiss error" });
    await user.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("renders direct NotificationBanner notice with dismiss using default closeLabel, role, and ariaAtomic", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { container } = render(
      <NotificationBanner role="status" ariaAtomic={true} onClose={onClose}>
        Feed refresh scheduled
      </NotificationBanner>
    );

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-atomic", "true");
    expect(status).toHaveClass("border-border", "bg-card", "text-card-foreground");
    expect(status.firstElementChild).toHaveClass("flex-row", "items-center", "gap-4");

    const closeButton = screen.getByRole("button", {
      name: "Dismiss notification",
    });
    await user.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it("renders notice NotificationBanner with both action and dismiss using responsive wrap", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onClose = vi.fn();

    const { container } = render(
      <NotificationBanner
        tone="notice"
        role="status"
        ariaAtomic={false}
        onClose={onClose}
        action={
          <button type="button" onClick={onAction}>
            Open
          </button>
        }
      >
        Episode added
      </NotificationBanner>
    );

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-atomic", "false");
    expect(status).toHaveClass("border-border", "bg-card", "text-card-foreground");
    expect(status.firstElementChild).toHaveClass(
      "flex-col",
      "items-start",
      "gap-3",
      "md:flex-row",
      "md:items-center",
      "md:gap-4"
    );

    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await expectNoA11yViolations(container);
  });

  it("renders notice-style undo banner countdown and undo action", async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();

    render(
      <UndoBanner
        expiresAt={Date.now() + 15_000}
        message="Removed from playlist."
        onUndo={onUndo}
      />
    );

    const notice = screen.getByText(/Applying in \d+ sec\./).closest("[data-slot='notification-banner']");
    expect(notice).toHaveClass(
      "bg-card",
      "border-border",
      "text-card-foreground",
      "rounded-[16px]",
      "p-4"
    );

    expect(screen.getByText(/Applying in \d+ sec\./)).toBeInTheDocument();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(
      /Removed from playlist\. Undo available for \d+ seconds\./
    );
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText(/Applying in \d+ sec\./)).toHaveAttribute(
      "aria-hidden",
      "true"
    );

    const undoButton = screen.getByRole("button", { name: "Undo" });
    expect(undoButton).toHaveAttribute("data-variant", "default");
    await user.click(undoButton);
    expect(onUndo).toHaveBeenCalledTimes(1);
  });

  it("keeps screen-level banners in a fixed top overlay", () => {
    const { container } = render(
      <ScreenBannerStack>
        <div>Banner content</div>
      </ScreenBannerStack>
    );

    expect(container.firstChild).toHaveClass(
      "fixed",
      "top-[56px]",
      "pointer-events-none"
    );
  });

  it("portals ScreenBannerStack into a single shared ScreenBannerHost so global and screen banners do not overlap", () => {
    const { container } = render(
      <ScreenBannerHost
        banners={<ErrorBanner>Audio playback failed</ErrorBanner>}
      >
        <main>
          <ScreenBannerStack>
            <ErrorBanner>Failed to update proxy</ErrorBanner>
          </ScreenBannerStack>
        </main>
      </ScreenBannerHost>
    );

    const fixedBannerContainers = container.querySelectorAll(".fixed");
    expect(fixedBannerContainers).toHaveLength(1);

    const host = fixedBannerContainers[0]!;
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(2);
    expect(host).toContainElement(alerts[0]!);
    expect(host).toContainElement(alerts[1]!);
    expect(alerts[0]).toHaveTextContent("Audio playback failed");
    expect(alerts[1]).toHaveTextContent("Failed to update proxy");
  });

  it("announces loading states politely", () => {
    render(
      <>
        <ListLoadingState label="Loading subscriptions" />
        <CenterLoadingState label="Loading playlist" />
      </>
    );

    const statuses = screen.getAllByRole("status");
    expect(statuses).toHaveLength(2);
    for (const status of statuses) {
      expect(status).toHaveAttribute("aria-live", "polite");
      expect(status).toHaveAttribute("aria-busy", "true");
      expect(status).toHaveAttribute("aria-atomic", "true");
    }
  });
});
