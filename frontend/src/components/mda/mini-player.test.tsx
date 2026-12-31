import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { expectNoA11yViolations } from "@/test/axe";

import { MiniPlayer } from "./mini-player";

describe("MiniPlayer", () => {
  it("renders -15, Play/Pause, and +30 controls with no accessibility violations", async () => {
    const { container } = render(
      <TooltipProvider>
        <MiniPlayer playing={false} />
      </TooltipProvider>
    );

    expect(screen.getByRole("region", { name: "Mini player" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Go back 15 seconds" })
    ).toHaveTextContent("-15");
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Play" }).querySelector("svg")
    ).toHaveClass("size-[22px]");
    expect(
      screen.getByRole("button", { name: "Go forward 30 seconds" })
    ).toHaveTextContent("+30");

    await expectNoA11yViolations(container);
  });

  it("shows Pause when playing and triggers transport callbacks without background click side effects", async () => {
    const user = userEvent.setup();
    const onPlay = vi.fn();
    const onBack = vi.fn();
    const onForward = vi.fn();

    render(
      <TooltipProvider>
        <MiniPlayer
          playing
          onPlay={onPlay}
          onBack={onBack}
          onForward={onForward}
        />
      </TooltipProvider>
    );

    const region = screen.getByRole("region", { name: "Mini player" });
    await user.click(region);
    expect(onPlay).not.toHaveBeenCalled();
    expect(onBack).not.toHaveBeenCalled();
    expect(onForward).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Go back 15 seconds" }));
    const pauseButton = screen.getByRole("button", { name: "Pause" });
    expect(pauseButton.querySelector("svg")).toHaveClass("size-[22px]");
    expect(
      pauseButton.querySelector("svg path")?.getAttribute("stroke-width")
    ).toBe("1.6");
    await user.click(pauseButton);
    await user.click(screen.getByRole("button", { name: "Go forward 30 seconds" }));

    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onForward).toHaveBeenCalledTimes(1);
  });

  it("preserves keyboard focus when activated via Enter or Space, while blurring on pointer click", async () => {
    const user = userEvent.setup();
    const onPlay = vi.fn();
    const onBack = vi.fn();
    const onForward = vi.fn();

    render(
      <TooltipProvider>
        <MiniPlayer
          playing={false}
          onPlay={onPlay}
          onBack={onBack}
          onForward={onForward}
        />
      </TooltipProvider>
    );

    const playButton = screen.getByRole("button", { name: "Play" });
    playButton.focus();
    expect(playButton).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(playButton).toHaveFocus();

    await user.keyboard(" ");
    expect(onPlay).toHaveBeenCalledTimes(2);
    expect(playButton).toHaveFocus();

    const backButton = screen.getByRole("button", { name: "Go back 15 seconds" });
    backButton.focus();
    await user.keyboard("{Enter}");
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(backButton).toHaveFocus();

    const forwardButton = screen.getByRole("button", {
      name: "Go forward 30 seconds",
    });
    forwardButton.focus();
    await user.keyboard(" ");
    expect(onForward).toHaveBeenCalledTimes(1);
    expect(forwardButton).toHaveFocus();

    await user.click(playButton);
    expect(onPlay).toHaveBeenCalledTimes(3);
    expect(playButton).not.toHaveFocus();
  });
});
