import { cn } from "@/lib/utils";

/**
 * Renders masked monochrome SVG assets for player transport icons so they
 * inherit semantic `currentColor` tokens in both light and dark themes.
 */
export function PlayerAssetIcon({
  src,
  name,
  className,
  assetClassName,
}: {
  src: string;
  name: "backward" | "forward" | "play" | "speed";
  className: string;
  assetClassName: string;
}) {
  return (
    <span
      className={cn("relative block shrink-0", className)}
      data-player-icon={name}
      aria-hidden="true"
    >
      <span
        className={cn("absolute bg-current", assetClassName)}
        style={{
          maskImage: `url("${src}")`,
          maskPosition: "center",
          maskRepeat: "no-repeat",
          maskSize: "100% 100%",
          WebkitMaskImage: `url("${src}")`,
          WebkitMaskPosition: "center",
          WebkitMaskRepeat: "no-repeat",
          WebkitMaskSize: "100% 100%",
        }}
      />
    </span>
  );
}
