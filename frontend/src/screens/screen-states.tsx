import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { MultiplicationSignIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type ScreenStateProps = {
  actions?: ReactNode;
  className?: string;
  description?: string;
  title: string;
};

const ScreenBannerPortalContext = createContext<HTMLElement | null>(null);

export function ScreenBannerHost({
  banners,
  children,
}: {
  banners?: ReactNode;
  children: ReactNode;
}) {
  const [portalTarget, setPortalTarget] = useState<HTMLDivElement | null>(null);

  return (
    <ScreenBannerPortalContext.Provider value={portalTarget}>
      <div
        data-slot="screen-banner-host"
        className="pointer-events-none fixed top-[56px] left-1/2 z-50 flex w-full max-w-[1040px] -translate-x-1/2 flex-col gap-3 px-4 md:top-[100px]"
      >
        {banners}
        <div
          ref={setPortalTarget}
          className="flex flex-col gap-3 empty:hidden"
        />
      </div>
      {children}
    </ScreenBannerPortalContext.Provider>
  );
}

export function ScreenBannerStack({
  children,
}: {
  children: ReactNode;
}) {
  const portalTarget = useContext(ScreenBannerPortalContext);

  if (portalTarget) {
    return createPortal(children, portalTarget);
  }

  return (
    <div className="pointer-events-none fixed top-[56px] left-1/2 z-50 flex w-full max-w-[1040px] -translate-x-1/2 flex-col gap-3 px-4 md:top-[100px]">
      {children}
    </div>
  );
}

function getRemainingSeconds(expiresAt: number, now: number) {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

export type NotificationBannerTone = "error" | "notice";

export function NotificationBanner({
  action,
  ariaAtomic,
  children,
  className,
  closeLabel = "Dismiss notification",
  onClose,
  role,
  tone = "notice",
}: {
  action?: ReactNode;
  ariaAtomic?: boolean;
  children: ReactNode;
  className?: string;
  closeLabel?: string;
  onClose?: () => void;
  role?: "alert" | "status";
  tone?: NotificationBannerTone;
}) {
  return (
    <div
      data-slot="notification-banner"
      role={role}
      aria-atomic={ariaAtomic}
      className={cn(
        "pointer-events-auto flex w-full items-center gap-4 overflow-hidden rounded-[16px] border bg-card p-4 text-sm leading-5 font-medium text-card-foreground shadow-md",
        tone === "error" ? "border-destructive" : "border-border",
        className
      )}
    >
      <div
        className={cn(
          "flex min-w-0 flex-1",
          action && onClose
            ? "flex-col items-start gap-3 md:flex-row md:items-center md:gap-4"
            : "flex-row items-center gap-4"
        )}
      >
        <div className="min-w-0 flex-1 break-words">{children}</div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
      {onClose ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11 shrink-0 rounded-[10px] border-0 bg-background text-primary shadow-sm hover:bg-background/80 hover:text-primary dark:bg-background dark:hover:bg-background/80 [&_svg]:!size-6"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <HugeiconsIcon icon={MultiplicationSignIcon} aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

export function ErrorBanner({
  children,
  className,
  onClose,
  onRetry,
  retryLabel = "Retry",
}: {
  children: ReactNode;
  className?: string;
  onClose?: () => void;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <NotificationBanner
      tone="error"
      role="alert"
      ariaAtomic={true}
      className={className}
      closeLabel="Dismiss error"
      onClose={onClose}
      action={
        onRetry ? (
          <Button
            type="button"
            variant="default"
            className="h-8 shrink-0 rounded-[6px] border border-border px-3 text-sm leading-5 font-medium shadow-xs hover:bg-primary/90"
            onClick={onRetry}
          >
            {retryLabel}
          </Button>
        ) : undefined
      }
    >
      {children}
    </NotificationBanner>
  );
}

export function UndoBanner({
  expiresAt,
  message,
  onUndo,
}: {
  expiresAt: number;
  message: string;
  onUndo: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [initialRemainingSeconds] = useState(() =>
    getRemainingSeconds(expiresAt, Date.now())
  );
  const remainingSeconds = getRemainingSeconds(expiresAt, now);

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(Date.now());
    }, 250);

    return () => window.clearInterval(interval);
  }, []);

  return (
    <NotificationBanner
      tone="notice"
      action={
        <Button
          variant="default"
          type="button"
          className="h-8 shrink-0 rounded-[6px] border border-border px-3 text-sm leading-5 font-medium shadow-xs hover:bg-primary/90"
          onClick={onUndo}
        >
          Undo
        </Button>
      }
    >
      <span
        className="sr-only"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {message} Undo available for {initialRemainingSeconds} seconds.
      </span>
      <span aria-hidden="true">
        {message} Applying in {remainingSeconds} sec.
      </span>
    </NotificationBanner>
  );
}

export function EmptyState({
  actions,
  className,
  description,
  title,
}: ScreenStateProps) {
  return (
    <section
      className={cn(
        "flex min-h-[228px] w-full items-center justify-center rounded-md bg-card p-6 md:min-h-[560px] md:rounded-lg md:p-12",
        className
      )}
    >
      <div className="flex max-w-96 flex-col items-center gap-6 text-center">
        <div className="flex flex-col gap-2">
          <h2 className="text-lg leading-7 font-medium text-card-foreground">
            {title}
          </h2>
          {description ? (
            <p className="text-sm leading-5 text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center justify-center gap-3">
            {actions}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function ListLoadingState({
  className,
  label,
}: {
  className?: string;
  label: string;
}) {
  return (
    <div
      className={cn(
        "flex w-full flex-col gap-4 md:min-h-[560px] md:gap-3 md:rounded-lg md:bg-card md:p-6",
        className
      )}
      aria-label={label}
      aria-busy="true"
      aria-live="polite"
      aria-atomic="true"
      role="status"
    >
      <span className="sr-only">{label}</span>
      <div className="flex gap-4 overflow-hidden md:grid md:grid-cols-4 md:gap-5">
        <Skeleton className="h-[390px] w-[320px] shrink-0 rounded-2xl md:h-[220px] md:w-auto md:rounded-lg" />
        <Skeleton className="h-[390px] w-16 shrink-0 rounded-2xl md:hidden" />
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton className="hidden h-[220px] rounded-lg md:block" key={index} />
        ))}
      </div>
      <Skeleton className="mt-1 h-[228px] rounded-2xl md:mt-2 md:h-[50px] md:rounded-md" />
      <Skeleton className="h-[116px] rounded-[16px] md:h-[70px] md:rounded-md" />
      <Skeleton className="h-[116px] rounded-[16px] md:h-[70px] md:rounded-md" />
      <Skeleton className="h-[116px] rounded-[16px] md:h-[70px] md:rounded-md" />
    </div>
  );
}

export function CenterLoadingState({
  className,
  label,
}: {
  className?: string;
  label: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[560px] w-full items-center justify-center rounded-lg bg-card p-12",
        className
      )}
      aria-label={label}
      aria-busy="true"
      aria-live="polite"
      aria-atomic="true"
      role="status"
    >
      <div className="flex w-full max-w-[480px] flex-col gap-4">
        <span className="sr-only">{label}</span>
        <Skeleton className="mx-auto size-40 rounded-lg" />
        <Skeleton className="h-7 w-full rounded-md" />
        <Skeleton className="mx-auto h-5 w-2/3 rounded-md" />
        <Skeleton className="h-2 w-full rounded-full" />
        <div className="flex justify-center gap-4">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="size-12 rounded-full" />
          <Skeleton className="size-8 rounded-full" />
        </div>
      </div>
    </div>
  );
}
