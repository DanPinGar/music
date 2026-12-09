import type { Video } from "@segno/api-client";
import { DrumIcon, RotateCwIcon, XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isAnalyzing } from "./use-analysis";

/** The stages of an analysis the engine reports, each with its own words. */
const STAGES = ["beats", "sections"] as const;
type Stage = (typeof STAGES)[number];

function isStage(stage: string | null | undefined): stage is Stage {
  return (STAGES as readonly (string | null | undefined)[]).includes(stage);
}

/**
 * The analysis of the video's sound in the player's header: a button to find its beats, bars
 * and sections, its progress with a way to cancel it, or why it failed. Once done it shows
 * nothing: the grid and the sections are in the player.
 */
export function AnalysisStatus({
  video,
  engineReady,
  onStart,
  onCancel,
  className,
}: {
  video: Video;
  /** Whether the analysis engine is installed. */
  engineReady: boolean;
  onStart: () => void;
  onCancel: (job: string) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const job = video.analysis;
  if (!engineReady) return null;

  if (job && isAnalyzing(video)) {
    const percent = Math.round(job.progress * 100);
    const label =
      job.status === "queued"
        ? t("analysis.queued")
        : isStage(job.stage)
          ? t(`analysis.stages.${job.stage}`, { percent })
          : t("analysis.running", { percent });
    return (
      <div className={cn("flex items-center gap-2", className)} data-testid="analysis">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-xs text-muted-foreground">{label}</span>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-sky-500 transition-[width] duration-500"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("analysis.cancel")}
          title={t("analysis.cancel")}
          onClick={(event) => {
            event.currentTarget.blur();
            onCancel(job.id);
          }}
          data-testid="analysis-cancel"
        >
          <XIcon />
        </Button>
      </div>
    );
  }

  const failed = job?.status === "failed" ? job.error : null;
  if (job?.status === "done") return null;
  return (
    <div className={cn("flex items-center gap-2", className)} data-testid="analysis">
      {failed && (
        <span
          className="truncate text-xs text-amber-500"
          title={failed.message}
          data-testid="analysis-error"
        >
          {t("analysis.failed", { reason: t(`notes.errors.${failed.code}`) })}
        </span>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={video.status !== "ready"}
        aria-label={failed ? t("analysis.retry") : t("analysis.detect")}
        title={`${failed ? t("analysis.retry") : t("analysis.detect")}: ${t("analysis.help")}`}
        onClick={(event) => {
          event.currentTarget.blur();
          onStart();
        }}
        data-testid="analyze"
      >
        {failed ? <RotateCwIcon /> : <DrumIcon />}
      </Button>
    </div>
  );
}
