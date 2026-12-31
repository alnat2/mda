import {
  Backward02Icon,
  Forward02Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type MiniPlayerProps = {
  className?: string;
  playing?: boolean;
  onPlay?: () => void;
  onBack?: () => void;
  onForward?: () => void;
};

function MiniPlayerSeekButton({
  label,
  caption,
  mirrored,
  onClick,
}: {
  label: string;
  caption: string;
  mirrored?: boolean;
  onClick?: () => void;
}) {
  const icon = (
    <HugeiconsIcon
      icon={mirrored ? Forward02Icon : Backward02Icon}
      className="size-[26px] shrink-0"
      strokeWidth={1.5}
      aria-hidden="true"
    />
  );

  const captionNode = (
    <span className="font-[family-name:var(--font-caption)] text-xs leading-4 font-semibold whitespace-nowrap">
      {caption}
    </span>
  );

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-label={label}
          className="inline-flex h-11 w-[56px] shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-none transition-colors hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          type="button"
          onClick={(event) => {
            onClick?.();
            // Blur only on pointer clicks; preserve focus when activated by keyboard.
            if (event.detail > 0) {
              event.currentTarget?.blur();
            }
          }}
        >
          <span className="flex items-end justify-center gap-1">
            {mirrored ? (
              <>
                {icon}
                {captionNode}
              </>
            ) : (
              <>
                {captionNode}
                {icon}
              </>
            )}
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Compact floating playback controls matching Figma `mini-player` (`1843:13291`).
 * Tapping the container background intentionally performs no action.
 */
export function MiniPlayer({
  className,
  playing = false,
  onPlay,
  onBack,
  onForward,
}: MiniPlayerProps) {
  const playPauseLabel = playing ? "Pause" : "Play";

  return (
    <div
      role="region"
      aria-label="Mini player"
      data-slot="mini-player"
      className={cn(
        "inline-flex h-[52px] w-[200px] items-center justify-center rounded-2xl border border-border bg-card px-[15px] py-[3px] text-card-foreground shadow-[0_8px_20px_rgba(0,0,0,0.16),0_2px_6px_rgba(0,0,0,0.1)] dark:shadow-[0_10px_24px_rgba(0,0,0,0.55),0_3px_8px_rgba(0,0,0,0.4)]",
        className
      )}
    >
      <div className="flex h-11 items-center gap-2">
        <MiniPlayerSeekButton
          label="Go back 15 seconds"
          caption="-15"
          onClick={onBack}
        />

        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label={playPauseLabel}
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_4px_6px_rgba(0,0,0,0.2),0_2px_4px_rgba(0,0,0,0.15)] outline-none transition-colors hover:bg-primary/90 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:shadow-[0_4px_6px_rgba(0,0,0,0.35),0_2px_4px_rgba(0,0,0,0.25)]"
              type="button"
              onClick={(event) => {
                onPlay?.();
                // Blur only on pointer clicks; preserve focus when activated by keyboard.
                if (event.detail > 0) {
                  event.currentTarget?.blur();
                }
              }}
            >
              <HugeiconsIcon
                icon={playing ? PauseIcon : PlayIcon}
                strokeWidth={1.6}
                className="size-[22px]"
                aria-hidden="true"
              />
            </button>
          </TooltipTrigger>
          <TooltipContent>{playPauseLabel}</TooltipContent>
        </Tooltip>

        <MiniPlayerSeekButton
          label="Go forward 30 seconds"
          caption="+30"
          mirrored
          onClick={onForward}
        />
      </div>
    </div>
  );
}
