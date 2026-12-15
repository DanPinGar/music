import {
  LoaderCircleIcon,
  type LucideIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
  Volume2Icon,
} from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { notePlayer, type Playback } from "./note-player";

/** What the note player is doing, kept up to date. */
export function usePlayback(): Playback | null {
  return useSyncExternalStore(notePlayer.subscribe, notePlayer.state);
}

/** The playback of `id`, if it is the one playing (or loading, or failed). */
export function usePlaybackOf(id: string): Playback | null {
  const snapshot = useCallback(() => {
    const playback = notePlayer.state();
    return playback?.id === id ? playback : null;
  }, [id]);
  return useSyncExternalStore(notePlayer.subscribe, snapshot);
}

/**
 * Listen, then stop: a button for one thing the note player plays, showing whether the piano
 * is loading, playing it, or failed to load (then it retries).
 */
export function PlayButton({
  state,
  onClick,
  label,
  className,
  testId = "play",
}: {
  state: Playback | null;
  onClick: () => void;
  /** Instead of "Listen". */
  label?: string;
  className?: string;
  testId?: string;
}) {
  const { t } = useTranslation();
  const status = state?.status ?? "idle";
  const looks: Record<typeof status, [LucideIcon, string]> = {
    idle: [PlayIcon, label ?? t("music.play")],
    loading: [LoaderCircleIcon, t("music.loading")],
    playing: [SquareIcon, t("music.stop")],
    failed: [RotateCcwIcon, t("music.retry")],
  };
  const [Icon, text] = looks[status];
  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      onClick={onClick}
      title={status === "failed" ? t("music.failed") : undefined}
      data-testid={testId}
      data-state={status}
    >
      <Icon className={cn(status === "loading" && "animate-spin")} />
      {text}
    </Button>
  );
}

/**
 * The same as {@link PlayButton}, as a small icon with no text, to go next to a chord or a
 * progression: it plays, stops, shows the piano loading, or retries.
 */
export function PlayIconButton({
  state,
  onClick,
  label,
  className,
  testId = "play",
}: {
  state: Playback | null;
  onClick: () => void;
  /** What it plays, for screen readers and the tooltip ("Listen to C7"). */
  label: string;
  className?: string;
  testId?: string;
}) {
  const { t } = useTranslation();
  const status = state?.status ?? "idle";
  const looks: Record<typeof status, [LucideIcon, string]> = {
    idle: [Volume2Icon, label],
    loading: [LoaderCircleIcon, t("music.loading")],
    playing: [SquareIcon, t("music.stop")],
    failed: [RotateCcwIcon, t("music.failed")],
  };
  const [Icon, text] = looks[status];
  return (
    <button
      type="button"
      className={cn(
        "inline-flex size-4 shrink-0 items-center justify-center rounded-sm align-[-0.125em] text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        status !== "idle" && "text-primary",
        className,
      )}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      aria-label={text}
      title={text}
      data-testid={testId}
      data-state={status}
    >
      <Icon className={cn("size-3.5", status === "loading" && "animate-spin")} />
    </button>
  );
}
