import { DownloadIcon, ExternalLinkIcon, RotateCwIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { usePlatform } from "@/api/api-context";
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
import { RELEASES_URL } from "@/lib/support";
import type { UpdateInfo } from "@/platform/platform";

export interface UpdateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  update: UpdateInfo | null;
  installing: boolean;
  progress: number | null;
  installed: boolean;
  error: string | null;
  onInstall: () => void;
  onRestart: () => void;
}

/** Shows release notes for an available update, download progress, and restart action. */
export function UpdateDialog({
  open,
  onOpenChange,
  update,
  installing,
  progress,
  installed,
  error,
  onInstall,
  onRestart,
}: UpdateDialogProps) {
  const { t } = useTranslation();
  const platform = usePlatform();

  if (!update) return null;
  const percent = progress !== null ? Math.round(progress * 100) : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg" data-testid="update-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span>{t("updates.availableTitle")}</span>
            <Badge variant="secondary" className="font-mono text-xs font-normal">
              v{update.currentVersion} → v{update.version}
            </Badge>
          </DialogTitle>
          <DialogDescription>{t("updates.availableDescription")}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          {update.body && (
            <div className="prose prose-sm prose-invert max-h-56 overflow-y-auto rounded-md border bg-muted/30 p-3 text-xs">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{update.body}</ReactMarkdown>
            </div>
          )}

          {!update.inPlaceSupported && (
            <p className="text-xs text-muted-foreground">{t("updates.manualMacHint")}</p>
          )}

          {installing && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{t("updates.downloading")}</span>
                {percent !== null && <span className="font-mono">{percent} %</span>}
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{ width: `${percent ?? 50}%` }}
                />
              </div>
            </div>
          )}

          {installed && (
            <p className="text-xs font-medium text-primary">{t("updates.readyToRestart")}</p>
          )}

          {error && <p className="text-xs break-words text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={installing}>
            {t("common.close")}
          </Button>
          {installed ? (
            <Button onClick={onRestart} data-testid="update-restart">
              <RotateCwIcon />
              {t("updates.restart")}
            </Button>
          ) : update.inPlaceSupported ? (
            <Button onClick={onInstall} disabled={installing} data-testid="update-install">
              <DownloadIcon />
              {installing ? t("updates.downloading") : t("updates.install")}
            </Button>
          ) : (
            <Button
              onClick={() => void platform.openExternalUrl(RELEASES_URL)}
              data-testid="update-open-releases"
            >
              <ExternalLinkIcon />
              {t("updates.openDownloads")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
