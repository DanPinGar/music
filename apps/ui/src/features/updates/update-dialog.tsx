import { DownloadIcon, ExternalLinkIcon, RotateCwIcon } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown, { type Components } from "react-markdown";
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
  const markdownComponents = useMemo<Components>(
    () => ({
      a: ({ href, children }) => (
        <a
          href={href}
          className="text-primary underline underline-offset-2 hover:opacity-80"
          onClick={(event) => {
            event.preventDefault();
            if (href && /^https?:\/\//i.test(href)) {
              void platform.openExternalUrl(href).catch(() => {
                // External URL may not be allowlisted; never navigate the webview away.
              });
            }
          }}
        >
          {children}
        </a>
      ),
    }),
    [platform],
  );

  if (!update) return null;
  const percent = progress !== null ? Math.round(progress * 100) : null;
  const handleOpenChange = (next: boolean) => {
    if (!next && installing) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="sm:max-w-lg"
        showCloseButton={!installing}
        data-testid="update-dialog"
      >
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
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border bg-muted/30 p-3 text-xs leading-relaxed break-words text-foreground/90 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[11px] [&_em]:italic [&_h1]:font-heading [&_h1]:text-sm [&_h1]:font-semibold [&_h2]:mt-3 [&_h2]:font-heading [&_h2]:text-xs [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-heading [&_h3]:text-xs [&_h3]:font-medium [&_li+li]:mt-0.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:bg-muted/50 [&_pre]:p-2 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-4">
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                {update.body}
              </ReactMarkdown>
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
