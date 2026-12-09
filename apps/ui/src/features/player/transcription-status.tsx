import { notesMidiUrl, type Video } from "@segno/api-client";
import {
  AudioLinesIcon,
  DownloadIcon,
  LoaderCircleIcon,
  PackagePlusIcon,
  RotateCwIcon,
  XIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useApiConfig } from "@/api/api-context";
import { Button } from "@/components/ui/button";
import { useEngine, useInstallEngine } from "@/features/tools/use-engine";
import { cn } from "@/lib/utils";
import { isTranscribing } from "./use-transcription";

/** The stages of a transcription the engine reports, each with its own words. */
const STAGES = ["keyboard", "frames", "notes", "audio"] as const;
type Stage = (typeof STAGES)[number];

function isStage(stage: string | null | undefined): stage is Stage {
  return (STAGES as readonly (string | null | undefined)[]).includes(stage);
}

/**
 * The video's transcription in the player's header: a button to start it, its progress with
 * a way to cancel it, why it failed, or, once there are notes, the MIDI file. Its buttons show
 * only their symbols; the words are in their tooltips.
 */
export function TranscriptionStatus({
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
  const config = useApiConfig();
  const job = video.transcription;
  const engine = useEngine().data;
  const installEngine = useInstallEngine();

  if (job && isTranscribing(video)) {
    const percent = Math.round(job.progress * 100);
    const label =
      job.status === "queued"
        ? t("notes.queued")
        : isStage(job.stage)
          ? t(`notes.stages.${job.stage}`, { percent })
          : t("notes.running", { percent });
    return (
      <div className={cn("flex items-center gap-2", className)} data-testid="transcription">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate text-xs text-muted-foreground">{label}</span>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-500"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("notes.cancel")}
          title={t("notes.cancel")}
          onClick={(event) => {
            event.currentTarget.blur();
            onCancel(job.id);
          }}
          data-testid="transcription-cancel"
        >
          <XIcon />
        </Button>
      </div>
    );
  }

  const failed = job?.status === "failed" ? job.error : null;
  const hasNotes = video.notes_revision !== null && video.notes_revision !== undefined;

  // Without the engine: install it (once, on demand), or follow its install.
  if (!engineReady && engine?.state === "installing") {
    return (
      <div
        className={cn("flex items-center gap-2 text-xs text-muted-foreground", className)}
        data-testid="engine-installing"
      >
        <LoaderCircleIcon className="size-3.5 shrink-0 animate-spin" />
        <span className="truncate">{t(`engine.steps.${engine.step ?? "tools"}`)}</span>
      </div>
    );
  }
  if (!engineReady && (engine?.state === "missing" || engine?.state === "failed")) {
    return (
      <div className={cn("flex items-center gap-2", className)} data-testid="transcription">
        {engine.state === "failed" && (
          <span
            className="truncate text-xs text-amber-500"
            title={engine.error ?? undefined}
            data-testid="engine-error"
          >
            {t("engine.failed")}
          </span>
        )}
        <Button
          variant="outline"
          size="icon-sm"
          disabled={installEngine.isPending}
          aria-label={engine.state === "failed" ? t("engine.retry") : t("engine.install")}
          title={`${engine.state === "failed" ? t("engine.retry") : t("engine.install")}: ${t("engine.installHelp")}`}
          onClick={(event) => {
            event.currentTarget.blur();
            installEngine.mutate();
          }}
          data-testid="engine-install"
        >
          {engine.state === "failed" ? <RotateCwIcon /> : <PackagePlusIcon />}
        </Button>
      </div>
    );
  }
  const start = (
    <Button
      variant={hasNotes ? "ghost" : "outline"}
      size="icon-sm"
      disabled={!engineReady || video.status !== "ready"}
      aria-label={failed ? t("notes.retry") : t("notes.transcribe")}
      title={`${failed ? t("notes.retry") : t("notes.transcribe")}: ${engineReady ? t("notes.transcribeHelp") : t("notes.noEngine")}`}
      onClick={(event) => {
        event.currentTarget.blur();
        onStart();
      }}
      data-testid="transcribe"
    >
      {failed ? <RotateCwIcon /> : <AudioLinesIcon />}
    </Button>
  );

  return (
    <div className={cn("flex items-center gap-2", className)} data-testid="transcription">
      {failed && (
        <span
          className="truncate text-xs text-amber-500"
          title={failed.message}
          data-testid="transcription-error"
        >
          {t("notes.failed", { reason: t(`notes.errors.${failed.code}`) })}
        </span>
      )}
      {hasNotes && !failed && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("commands.exportMidi")}
          title={t("commands.exportMidi")}
          nativeButton={false}
          render={<a href={notesMidiUrl(config, video.id)} download data-testid="export-midi" />}
        >
          <DownloadIcon />
        </Button>
      )}
      {(!hasNotes || failed) && start}
    </div>
  );
}
