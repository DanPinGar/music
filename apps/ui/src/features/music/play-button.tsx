import {
  LoaderCircleIcon,
  type LucideIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
} from "lucide-react";
import { useSyncExternalStore } from "react";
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
  const playback = usePlayback();
  return playback?.id === id ? playback : null;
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
