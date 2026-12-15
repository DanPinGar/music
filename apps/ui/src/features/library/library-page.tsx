import type { Video } from "@segno/api-client";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpDownIcon,
  DownloadIcon,
  FilePlusIcon,
  FolderIcon,
  FolderPlusIcon,
  PencilIcon,
  SearchIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useApi } from "@/api/api-context";
import {
  dialogOpen,
  isTypingTarget,
  useCommandRegistry,
  useCommands,
} from "@/commands/commands-context";
import type { Command } from "@/commands/registry";
import { Shortcut } from "@/commands/shortcut";
import { SegnoMark } from "@/components/segno-mark";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { videosQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import {
  type Collection,
  collectionsStore,
  createCollection,
  deleteCollection,
  renameCollection,
} from "./collections";
import {
  allTags,
  DEFAULT_ORDER,
  filterVideos,
  LIBRARY_ORDERS,
  type LibraryOrder,
  sortVideos,
  youtubeId,
} from "./library-filters";
import { SheetMusicDialog } from "./sheet-music";
import { useImportVideos } from "./use-import-videos";
import { useLibraryActions } from "./use-library-actions";
import { DeleteVideoDialog, EditVideoDialog } from "./video-dialogs";
import { VideoRow } from "./video-row";

type VideoDialogState =
  | { readonly kind: "edit"; readonly videoId: string }
  | { readonly kind: "delete"; readonly videoId: string }
  | { readonly kind: "sheet-music"; readonly videoId: string }
  | null;

const ORDER_KEY = "segno.library.order";

function storedOrder(): LibraryOrder {
  try {
    const stored = localStorage.getItem(ORDER_KEY);
    return LIBRARY_ORDERS.find((order) => order === stored) ?? DEFAULT_ORDER;
  } catch {
    return DEFAULT_ORDER;
  }
}

function storeOrder(order: LibraryOrder): void {
  try {
    localStorage.setItem(ORDER_KEY, order);
  } catch {
    // Storage unavailable: the library opens in the default order.
  }
}

/** Start screen: the videos downloaded or imported so far. */
export function LibraryPage() {
  const { t } = useTranslation();
  const api = useApi();
  const registry = useCommandRegistry();
  const { pickAndImport } = useImportVideos();
  const { download } = useLibraryActions();
  const videos = useQuery({
    ...videosQuery(api),
    // Follow downloads and preparations while any is running.
    refetchInterval: (query) =>
      query.state.data?.some((video) => video.preparation || video.download) ? 1_000 : false,
  });
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [collectionId, setCollectionId] = useState<string | null>(null);
  const [collectionDialog, setCollectionDialog] = useState<
    | { readonly mode: "create" }
    | { readonly mode: "rename"; readonly collection: Collection }
    | null
  >(null);
  const [videoDialog, setVideoDialog] = useState<VideoDialogState>(null);
  const openEdit = useCallback(
    (video: Video) => setVideoDialog({ kind: "edit", videoId: video.id }),
    [],
  );
  const openDelete = useCallback(
    (video: Video) => setVideoDialog({ kind: "delete", videoId: video.id }),
    [],
  );
  const openSheetMusic = useCallback(
    (video: Video) => setVideoDialog({ kind: "sheet-music", videoId: video.id }),
    [],
  );
  const closeVideoDialog = useCallback((open: boolean) => {
    if (!open) setVideoDialog(null);
  }, []);
  const collections = useStore(collectionsStore);
  const [order, setOrder] = useState(storedOrder);
  const search = useRef<HTMLInputElement>(null);

  // A YouTube link pasted anywhere in the library (outside text fields) is downloaded.
  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      if (isTypingTarget(event.target) || dialogOpen()) return;
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (youtubeId(text) === null) return;
      event.preventDefault();
      void download(text.trim());
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [download]);

  const commands = useMemo<Command[]>(
    () => [
      {
        id: "library.search",
        title: "commands.searchLibrary",
        group: "general",
        keys: ["Ctrl+F", "/"],
        run: () => search.current?.focus(),
      },
    ],
    [],
  );
  useCommands(commands);

  const all = videos.data ?? [];
  const activeDialogVideo = useMemo(
    () => (videoDialog ? (all.find((video) => video.id === videoDialog.videoId) ?? null) : null),
    [all, videoDialog],
  );
  const tags = useMemo(() => allTags(all), [all]);
  const activeCollection = useMemo(
    () => (collectionId ? (collections.find((item) => item.id === collectionId) ?? null) : null),
    [collections, collectionId],
  );
  const shown = useMemo(() => {
    const base = activeCollection
      ? all.filter((video) => activeCollection.videoIds.includes(video.id))
      : all;
    return sortVideos(filterVideos(base, query, tag), order);
  }, [all, activeCollection, query, tag, order]);
  const filtering = query.trim() !== "" || tag !== null || activeCollection !== null;
  const clearFilters = () => {
    setQuery("");
    setTag(null);
    setCollectionId(null);
  };

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5 px-5 py-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-baseline gap-2.5">
            <h1 className="font-heading text-2xl font-semibold tracking-tight">
              {t("library.title")}
            </h1>
            {videos.isSuccess && all.length > 0 && (
              <span className="rounded-full border border-border/80 bg-card/80 px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                {all.length}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{t("library.subtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void pickAndImport()}>
            <FilePlusIcon />
            {t("library.import")}
            <Shortcut binding="Ctrl+O" className="ml-1" />
          </Button>
          <Button onClick={() => registry.execute("library.download")} data-testid="download">
            <DownloadIcon />
            {t("library.download")}
            <Shortcut binding="Ctrl+D" className="ml-1" />
          </Button>
        </div>
      </div>

      {videos.isPending && <p className="text-sm text-muted-foreground">{t("common.loading")}</p>}

      {videos.isError && (
        <Card>
          <CardHeader>
            <CardTitle>{t("library.error")}</CardTitle>
            <CardDescription>{videos.error.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" onClick={() => void videos.refetch()}>
              {t("common.retry")}
            </Button>
          </CardContent>
        </Card>
      )}

      {videos.isSuccess && all.length === 0 && (
        <EmptyLibrary
          onImport={() => void pickAndImport()}
          onDownload={() => registry.execute("library.download")}
        />
      )}
      {videos.isSuccess && all.length > 0 && (
        <>
          <div className="studio-card flex flex-col gap-2.5 rounded-xl p-3 ring-1 ring-border">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-60 flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={search}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      if (query !== "") setQuery("");
                      else event.currentTarget.blur();
                    }
                  }}
                  placeholder={t("library.search")}
                  aria-label={t("library.search")}
                  className="pl-8"
                  data-testid="library-search"
                />
              </div>
              <OrderMenu
                order={order}
                onChange={(next) => {
                  setOrder(next);
                  storeOrder(next);
                }}
              />
              {filtering && (
                <span className="text-xs text-muted-foreground">
                  {t("library.count", { shown: shown.length, total: all.length })}
                </span>
              )}
            </div>
            <CollectionsBar
              collections={collections}
              active={activeCollection}
              videos={all}
              onSelect={setCollectionId}
              onCreate={() => setCollectionDialog({ mode: "create" })}
              onRename={(collection) => setCollectionDialog({ mode: "rename", collection })}
              onDelete={(collection) => {
                deleteCollection(collection.id);
                if (collectionId === collection.id) setCollectionId(null);
              }}
            />
            {tags.length > 0 && <TagFilter tags={tags} active={tag} onChange={setTag} />}
          </div>
          {shown.length > 0 ? (
            <VideoList
              videos={shown}
              onEdit={openEdit}
              onDelete={openDelete}
              onShowSheetMusic={openSheetMusic}
            />
          ) : (
            <div className="flex flex-col items-center gap-3 py-12 text-sm text-muted-foreground">
              {t("library.noMatches")}
              <Button variant="outline" size="sm" onClick={clearFilters}>
                <XIcon />
                {t("library.clearFilters")}
              </Button>
            </div>
          )}
        </>
      )}
      <CollectionNameDialog
        dialog={collectionDialog}
        onClose={() => setCollectionDialog(null)}
        onSubmit={(name) => {
          if (!collectionDialog) return;
          if (collectionDialog.mode === "create") {
            const created = createCollection(name);
            if (created) setCollectionId(created.id);
          } else {
            renameCollection(collectionDialog.collection.id, name);
          }
          setCollectionDialog(null);
        }}
      />
      {activeDialogVideo && videoDialog?.kind === "edit" && (
        <EditVideoDialog
          key={activeDialogVideo.id}
          video={activeDialogVideo}
          open
          onOpenChange={closeVideoDialog}
        />
      )}
      {activeDialogVideo && videoDialog?.kind === "delete" && (
        <DeleteVideoDialog
          key={activeDialogVideo.id}
          video={activeDialogVideo}
          open
          onOpenChange={closeVideoDialog}
        />
      )}
      {activeDialogVideo && videoDialog?.kind === "sheet-music" && (
        <SheetMusicDialog
          key={activeDialogVideo.id}
          video={activeDialogVideo}
          open
          onOpenChange={closeVideoDialog}
        />
      )}
    </div>
  );
}

function EmptyLibrary({ onImport, onDownload }: { onImport: () => void; onDownload: () => void }) {
  const { t } = useTranslation();
  return (
    <Card className="relative items-center overflow-hidden py-14 text-center">
      <div
        className="pointer-events-none absolute -top-24 left-1/2 size-72 -translate-x-1/2 rounded-full bg-primary/12 blur-3xl"
        aria-hidden="true"
      />
      <div className="relative flex size-16 items-center justify-center rounded-2xl bg-primary/12 text-primary shadow-sm ring-1 ring-primary/30">
        <SegnoMark className="size-8" />
      </div>
      <CardHeader className="relative w-full max-w-md justify-items-center text-center">
        <CardTitle className="text-lg tracking-tight">{t("library.emptyTitle")}</CardTitle>
        <CardDescription className="leading-relaxed">
          {t("library.emptyBody")} <Shortcut binding="Ctrl+O" className="align-middle" />;{" "}
          {t("library.emptyDownload")} <Shortcut binding="Ctrl+D" className="align-middle" />
        </CardDescription>
      </CardHeader>
      <div className="relative flex flex-wrap items-center justify-center gap-2 pt-1">
        <Button variant="outline" onClick={onImport}>
          <FilePlusIcon />
          {t("library.import")}
        </Button>
        <Button onClick={onDownload}>
          <DownloadIcon />
          {t("library.download")}
        </Button>
      </div>
    </Card>
  );
}

function OrderMenu({
  order,
  onChange,
}: {
  order: LibraryOrder;
  onChange: (order: LibraryOrder) => void;
}) {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            className="gap-1.5"
            aria-label={t("library.sort")}
            data-testid="sort"
          />
        }
      >
        <ArrowUpDownIcon className="size-3.5 text-muted-foreground" />
        {t(`library.orders.${order}`)}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto">
        <DropdownMenuRadioGroup
          value={order}
          onValueChange={(value) => onChange(value as LibraryOrder)}
        >
          {LIBRARY_ORDERS.map((option) => (
            <DropdownMenuRadioItem key={option} value={option}>
              {t(`library.orders.${option}`)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TagFilter({
  tags,
  active,
  onChange,
}: {
  tags: string[];
  active: string | null;
  onChange: (tag: string | null) => void;
}) {
  const { t } = useTranslation();
  const chip = (selected: boolean) =>
    cn(
      "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all hover:bg-accent/70",
      selected
        ? "border-primary/50 bg-primary/14 text-primary"
        : "border-border/80 bg-background/40 text-muted-foreground hover:text-foreground",
    );
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="tag-filter">
      <button type="button" className={chip(active === null)} onClick={() => onChange(null)}>
        {t("library.allTags")}
      </button>
      {tags.map((tag) => {
        const selected = active?.toLowerCase() === tag.toLowerCase();
        return (
          <button
            key={tag}
            type="button"
            className={chip(selected)}
            aria-pressed={selected}
            onClick={() => onChange(selected ? null : tag)}
          >
            {tag}
          </button>
        );
      })}
    </div>
  );
}

/** The videos one under another, in the order chosen. */
function VideoList({
  videos,
  onEdit,
  onDelete,
  onShowSheetMusic,
}: {
  videos: Video[];
  onEdit: (video: Video) => void;
  onDelete: (video: Video) => void;
  onShowSheetMusic: (video: Video) => void;
}) {
  return (
    <ul className="studio-card flex flex-col divide-y divide-border/75 overflow-hidden rounded-xl ring-1 ring-border">
      {videos.map((video) => (
        <li key={video.id}>
          <VideoRow
            video={video}
            onEdit={onEdit}
            onDelete={onDelete}
            onShowSheetMusic={onShowSheetMusic}
          />
        </li>
      ))}
    </ul>
  );
}

function CollectionsBar({
  collections,
  active,
  videos,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: {
  collections: readonly Collection[];
  active: Collection | null;
  videos: readonly Video[];
  onSelect: (id: string | null) => void;
  onCreate: () => void;
  onRename: (collection: Collection) => void;
  onDelete: (collection: Collection) => void;
}) {
  const { t } = useTranslation();
  const existingIds = useMemo(() => new Set(videos.map((v) => v.id)), [videos]);
  const chip = (selected: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all hover:bg-accent/70",
      selected
        ? "border-primary/50 bg-primary/14 text-primary"
        : "border-border/80 bg-background/40 text-muted-foreground hover:text-foreground",
    );

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="collections-bar">
      {collections.length > 0 && (
        <button type="button" className={chip(active === null)} onClick={() => onSelect(null)}>
          <FolderIcon className="size-3" />
          {t("library.allCollections")}
        </button>
      )}
      {collections.map((collection) => {
        const selected = active?.id === collection.id;
        const count = collection.videoIds.filter((id) => existingIds.has(id)).length;
        return (
          <button
            key={collection.id}
            type="button"
            className={chip(selected)}
            aria-pressed={selected}
            onClick={() => onSelect(selected ? null : collection.id)}
            data-testid="collection-chip"
            data-collection-id={collection.id}
          >
            <span>{collection.name}</span>
            <span className="text-[10px] text-muted-foreground tabular-nums">{count}</span>
          </button>
        );
      })}
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-full border border-dashed px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        onClick={onCreate}
        data-testid="collection-create"
      >
        <FolderPlusIcon className="size-3" />
        {t("library.newCollection")}
      </button>
      {active && (
        <span className="ml-1 inline-flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("library.renameCollection")}
            title={t("library.renameCollection")}
            onClick={() => onRename(active)}
          >
            <PencilIcon className="size-3" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t("library.deleteCollection")}
            title={t("library.deleteCollection")}
            onClick={() => onDelete(active)}
          >
            <Trash2Icon className="size-3" />
          </Button>
        </span>
      )}
    </div>
  );
}

function CollectionNameDialog({
  dialog,
  onClose,
  onSubmit,
}: {
  dialog:
    | { readonly mode: "create" }
    | { readonly mode: "rename"; readonly collection: Collection }
    | null;
  onClose: () => void;
  onSubmit: (name: string) => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  useEffect(() => {
    if (!dialog) return;
    setName(dialog.mode === "rename" ? dialog.collection.name : "");
  }, [dialog]);

  return (
    <Dialog open={dialog !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm" data-testid="collection-dialog">
        <DialogHeader>
          <DialogTitle>
            {dialog?.mode === "rename" ? t("library.renameCollection") : t("library.newCollection")}
          </DialogTitle>
          <DialogDescription>{t("library.collectionDescription")}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (name.trim()) onSubmit(name.trim());
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            placeholder={t("library.collectionPlaceholder")}
            data-testid="collection-name-input"
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("common.close")}
            </Button>
            <Button type="submit" disabled={name.trim() === ""} data-testid="collection-save">
              {t("library.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
