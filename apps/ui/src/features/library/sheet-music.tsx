import { sheetMusicUrl, type Video } from "@segno/api-client";
import { ExternalLinkIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApiConfig, usePlatform } from "@/api/api-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { videoName } from "./library-filters";

/**
 * The song's sheet music, in the PDF viewer of the web view, fitted to its width, from its
 * first page or from `page`.
 */
export function SheetMusicFrame({
  video,
  page,
  className,
}: {
  video: Video;
  page?: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const config = useApiConfig();
  return (
    <iframe
      title={`${t("sheetMusic.title")} · ${videoName(video)}`}
      src={`${sheetMusicUrl(config, video)}#${page ? `page=${page}&` : ""}view=FitH`}
      className={cn("size-full border-0 bg-muted", className)}
      data-testid="sheet-music-frame"
    />
  );
}

/** Where the sheet music came from, as plain text to copy (links do not leave the app). */
export function SheetMusicSource({ video, className }: { video: Video; className?: string }) {
  const { t } = useTranslation();
  if (!video.sheet_music_source) return null;
  return (
    <span className={cn("min-w-0 truncate text-xs text-muted-foreground", className)}>
      {t("sheetMusic.source")}:{" "}
      <span className="select-all" title={video.sheet_music_source}>
        {video.sheet_music_source}
      </span>
    </span>
  );
}

/** The song's sheet music, large, over the page. */
export function SheetMusicDialog({
  video,
  open,
  onOpenChange,
}: {
  video: Video;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const platform = usePlatform();
  const openExternal = () => {
    void platform.openSheetMusic(video.id).catch(() => {
      toast.error(t("sheetMusic.openExternalFailed"));
    });
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[calc(100vh-2rem)] flex-col sm:max-w-[min(72rem,calc(100%-2rem))]"
        data-testid="sheet-music-dialog"
      >
        <DialogHeader className="pr-8">
          <div className="flex items-center justify-between gap-3">
            <DialogTitle className="truncate">
              {t("sheetMusic.title")} · {videoName(video)}
            </DialogTitle>
            {platform.kind === "desktop" && video.has_sheet_music && (
              <Button
                variant="outline"
                size="xs"
                onClick={openExternal}
                data-testid="sheet-music-open-external"
              >
                <ExternalLinkIcon />
                {t("sheetMusic.openExternal")}
              </Button>
            )}
          </div>
          <DialogDescription render={<div />}>
            <SheetMusicSource video={video} className="block" />
          </DialogDescription>
        </DialogHeader>
        {open && video.has_sheet_music && (
          <SheetMusicFrame video={video} className="min-h-0 flex-1 rounded-md" />
        )}
      </DialogContent>
    </Dialog>
  );
}
