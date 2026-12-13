import type { Video } from "@segno/api-client";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  CheckIcon,
  EllipsisIcon,
  FileMusicIcon,
  FilePlusIcon,
  FileXIcon,
  FolderIcon,
  ListMusicIcon,
  PencilIcon,
  RotateCwIcon,
  Trash2Icon,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { collectionsStore, toggleVideoInCollection } from "./collections";
import { DownloadStatus } from "./download-status";
import { libraryLine, playedMs, songDetails, songStyle, studyProgress } from "./library-filters";
import { PreparationStatus } from "./preparation-status";
import { SheetMusicDialog } from "./sheet-music";
import { SongKey } from "./song-key";
import { useLibraryActions } from "./use-library-actions";
import { DeleteVideoDialog, EditVideoDialog } from "./video-dialogs";
import { VideoThumbnail } from "./video-thumbnail";

/**
 * A video in the library's list: its name on one line, under it its duration, the song's key
 * and how its download or preparation goes, and a small picture at the end. Opens in the
 * player once ready; its harmonic analysis and its sheet music open from their own buttons.
 */
export function VideoRow({ video }: { video: Video }) {
  const { t } = useTranslation();
  const { retry } = useLibraryActions();
  const [sheetMusicOpen, setSheetMusicOpen] = useState(false);
  const ready = video.status === "ready";
  const failure = video.status === "failed";
  const name = libraryLine(video);
  const progress = ready ? studyProgress(video) : null;
  const progressPercent = progress !== null ? Math.round(progress * 100) : null;

  return (
    <article
      className={cn(
        "relative flex items-center gap-3 px-3 py-2 transition-colors",
        ready &&
          "hover:bg-muted/40 has-[a:focus-visible]:ring-3 has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset",
      )}
      data-testid="video-row"
      data-video-id={video.id}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {/* One line: a name too long ends in "…" and shows whole on hover. */}
        <h2
          className="truncate font-heading text-base leading-snug font-medium"
          title={name}
          data-testid="video-name"
        >
          {ready ? (
            <Link
              to="/videos/$videoId"
              params={{ videoId: video.id }}
              // The whole row opens the video.
              className="outline-none after:absolute after:inset-0"
            >
              <VideoName video={video} />
            </Link>
          ) : (
            <VideoName video={video} />
          )}
        </h2>
        {(!ready || video.duration_ms != null || video.key) && (
          <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
            {!ready && (
              <Badge variant={failure ? "destructive" : "secondary"}>
                {t(`library.status.${video.status}`)}
              </Badge>
            )}
            {video.duration_ms != null && (
              <span className="tabular-nums" data-testid="video-duration">
                {formatDuration(playedMs(video) ?? video.duration_ms)}
              </span>
            )}
            {/* Above the row's link, to open its details. */}
            <SongKey video={video} />
          </div>
        )}
        <DownloadStatus video={video} className="max-w-sm" />
        {/* Above the row's link, for the failure's tooltip. */}
        <PreparationStatus video={video} className="relative max-w-sm" />
        {failure && !video.download && (
          <div className="relative flex items-center gap-2">
            <span
              className="min-w-0 flex-1 truncate text-xs text-destructive"
              title={video.import_error ?? undefined}
            >
              {video.source === "youtube" ? t("library.downloadError") : t("library.importError")}
            </span>
            {video.source === "youtube" && (
              <Button size="xs" variant="outline" onClick={() => void retry(video)}>
                <RotateCwIcon />
                {t("common.retry")}
              </Button>
            )}
          </div>
        )}
      </div>
      {video.has_harmony && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="relative shrink-0"
          aria-label={t("harmony.open")}
          title={t("harmony.open")}
          nativeButton={false}
          render={<Link to="/harmony/$videoId" params={{ videoId: video.id }} />}
          data-testid="harmony-open"
        >
          <ListMusicIcon />
        </Button>
      )}
      {video.has_sheet_music && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="relative shrink-0"
          aria-label={t("sheetMusic.open")}
          title={t("sheetMusic.open")}
          onClick={() => setSheetMusicOpen(true)}
          data-testid="sheet-music-open"
        >
          <FileMusicIcon />
        </Button>
      )}
      <VideoMenu video={video} onShowSheetMusic={() => setSheetMusicOpen(true)} />
      <SheetMusicDialog video={video} open={sheetMusicOpen} onOpenChange={setSheetMusicOpen} />
      <div
        className="relative w-28 shrink-0 overflow-hidden rounded-md"
        data-testid="video-thumbnail"
      >
        <VideoThumbnail video={video} />
        {progressPercent !== null && (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1 bg-background/70"
            title={t("library.studiedProgress", { percent: progressPercent })}
            data-testid="video-progress"
            data-progress={progressPercent}
          >
            <div className="h-full bg-primary" style={{ width: `${progressPercent}%` }} />
          </div>
        )}
      </div>
    </article>
  );
}

/**
 * The song, then its artist and year, quieter, and its movement and style, quieter still:
 * "Passwonky · Fats Waller · 1936 · Jazz · Stride".
 */
function VideoName({ video }: { video: Video }) {
  return (
    <>
      {video.title}
      {songDetails(video).map((detail) => (
        <span key={detail} className="font-normal text-muted-foreground">
          {" · "}
          {detail}
        </span>
      ))}
      {songStyle(video).map((detail, index) => (
        <span
          key={`style-${detail}`}
          className="font-normal text-muted-foreground/70"
          data-testid={index === 0 && video.movement ? "video-movement" : "video-style"}
        >
          {" · "}
          {detail}
        </span>
      ))}
    </>
  );
}

/** "···": edit the song's details and tags, read its analysis, add, show or remove its sheet
 * music, or delete the video. */
function VideoMenu({ video, onShowSheetMusic }: { video: Video; onShowSheetMusic: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pickSheetMusic, removeSheetMusic, importNotesFile } = useLibraryActions();
  const collections = useStore(collectionsStore);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              className="relative shrink-0"
              aria-label={t("library.actions")}
              data-testid="video-menu"
            />
          }
        >
          <EllipsisIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          <DropdownMenuItem onClick={() => setEditing(true)} data-testid="video-edit">
            <PencilIcon />
            {t("library.edit")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {video.has_harmony && (
            <DropdownMenuItem
              onClick={() =>
                void navigate({ to: "/harmony/$videoId", params: { videoId: video.id } })
              }
              data-testid="harmony-show"
            >
              <ListMusicIcon />
              {t("harmony.open")}
            </DropdownMenuItem>
          )}
          {video.has_sheet_music && (
            <DropdownMenuItem onClick={onShowSheetMusic} data-testid="sheet-music-show">
              <FileMusicIcon />
              {t("sheetMusic.open")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => void pickSheetMusic(video)}
            data-testid="sheet-music-pick"
          >
            <FilePlusIcon />
            {video.has_sheet_music ? t("sheetMusic.replace") : t("sheetMusic.add")}
          </DropdownMenuItem>
          {video.has_sheet_music && (
            <DropdownMenuItem
              onClick={() => void removeSheetMusic(video)}
              data-testid="sheet-music-remove"
            >
              <FileXIcon />
              {t("sheetMusic.remove")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() => void importNotesFile(video)}
            data-testid="notes-import-file"
          >
            <FilePlusIcon />
            {t("notes.importFile")}
          </DropdownMenuItem>
          {collections.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                <FolderIcon className="size-3" />
                {t("library.collections")}
              </DropdownMenuLabel>
              {collections.map((collection) => {
                const member = collection.videoIds.includes(video.id);
                return (
                  <DropdownMenuItem
                    key={collection.id}
                    onClick={() => toggleVideoInCollection(collection.id, video.id)}
                    data-testid="video-collection-toggle"
                    data-collection-id={collection.id}
                  >
                    <CheckIcon className={cn("size-3.5", !member && "opacity-0")} />
                    {collection.name}
                  </DropdownMenuItem>
                );
              })}
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onClick={() => setDeleting(true)}
            data-testid="video-delete"
          >
            <Trash2Icon />
            {t("library.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <EditVideoDialog video={video} open={editing} onOpenChange={setEditing} />
      <DeleteVideoDialog video={video} open={deleting} onOpenChange={setDeleting} />
    </>
  );
}
