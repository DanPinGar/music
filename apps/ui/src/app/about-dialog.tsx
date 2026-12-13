import { BookOpenIcon, BugIcon, FileArchiveIcon, RefreshCwIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSystemInfo } from "@/api/use-system-info";
import { SegnoMark } from "@/components/segno-mark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const NOTICES = [
  {
    id: "piano",
    name: "Salamander Grand Piano V3",
    licence: "CC BY 3.0",
    detailKey: "about.notices.piano",
  },
  {
    id: "portraits",
    name: "Wikimedia Commons",
    licence: "Public Domain",
    detailKey: "about.notices.portraits",
  },
  {
    id: "transkun",
    name: "Transkun",
    licence: "MIT",
    detailKey: "about.notices.transkun",
  },
  {
    id: "beat-this",
    name: "Beat This!",
    licence: "MIT",
    detailKey: "about.notices.beatThis",
  },
  {
    id: "ffmpeg",
    name: "FFmpeg",
    licence: "LGPL v2.1+",
    detailKey: "about.notices.ffmpeg",
  },
  {
    id: "tools",
    name: "yt-dlp · Deno · uv",
    licence: "Unlicense · MIT · Apache-2.0",
    detailKey: "about.notices.tools",
  },
  {
    id: "stack",
    name: "Tauri · React · Rust · Python",
    licence: "MIT · Apache-2.0 · BSD · OFL-1.1",
    detailKey: "about.notices.stack",
  },
] as const;

export interface AboutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenGuide?: () => void;
  onCheckUpdates?: () => void;
  checkingUpdates?: boolean;
  onExportDiagnostics?: () => void;
  exportingDiagnostics?: boolean;
  onReportIssue?: () => void;
}

/** App metadata, proprietary copyright notice, third-party attributions, and support actions. */
export function AboutDialog({
  open,
  onOpenChange,
  onOpenGuide,
  onCheckUpdates,
  checkingUpdates = false,
  onExportDiagnostics,
  exportingDiagnostics = false,
  onReportIssue,
}: AboutDialogProps) {
  const { t } = useTranslation();
  const { data } = useSystemInfo();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl" data-testid="about-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <SegnoMark className="size-5 text-primary" />
            <span>{t("app.name")}</span>
            {data?.version && (
              <Badge variant="secondary" className="font-mono text-xs font-normal">
                v{data.version}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>{t("about.copyright")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <p className="text-xs leading-relaxed text-muted-foreground">{t("about.licenceNote")}</p>

          {data?.library_path && (
            <div className="rounded-md border bg-muted/30 px-3 py-2 text-xs">
              <div className="text-muted-foreground">{t("about.libraryLabel")}</div>
              <div className="mt-0.5 truncate font-mono select-all" title={data.library_path}>
                {data.library_path}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {t("about.thirdPartyHeading")}
            </h3>
            <ul
              className="max-h-56 divide-y overflow-y-auto rounded-md border px-3"
              data-testid="about-notices"
            >
              {NOTICES.map((notice) => (
                <li key={notice.id} className="flex flex-col gap-0.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{notice.name}</span>
                    <Badge variant="outline" className="shrink-0 font-mono text-[11px] font-normal">
                      {notice.licence}
                    </Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">{t(notice.detailKey)}</span>
                </li>
              ))}
            </ul>
          </div>

          {(onOpenGuide || onCheckUpdates || onExportDiagnostics || onReportIssue) && (
            <div className="flex flex-wrap gap-2">
              {onOpenGuide && (
                <Button variant="outline" size="sm" onClick={onOpenGuide} data-testid="about-guide">
                  <BookOpenIcon />
                  {t("about.guide")}
                </Button>
              )}
              {onCheckUpdates && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={checkingUpdates}
                  onClick={onCheckUpdates}
                  data-testid="about-check-updates"
                >
                  <RefreshCwIcon className={checkingUpdates ? "animate-spin" : undefined} />
                  {checkingUpdates ? t("updates.checking") : t("about.checkUpdates")}
                </Button>
              )}
              {onExportDiagnostics && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={exportingDiagnostics}
                  onClick={onExportDiagnostics}
                  data-testid="about-export-diagnostics"
                >
                  <FileArchiveIcon />
                  {t("about.exportDiagnostics")}
                </Button>
              )}
              {onReportIssue && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onReportIssue}
                  data-testid="about-report-issue"
                >
                  <BugIcon />
                  {t("about.reportIssue")}
                </Button>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
