import { ApiRequestError, expectData, type Problem, type Video } from "@segno/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApi, usePlatform } from "@/api/api-context";
import { useSystemInfo } from "@/api/use-system-info";
import { removeSrsCardsForVideo } from "@/features/exams/spaced-repetition";
import { forgetHarmonySong } from "@/features/harmony/last-harmony";
import { parseNotesFile, pickNotesFile } from "@/features/player/import-notes";
import { forgetLastVideo, lastVideoId } from "@/features/player/last-video";
import { removeVideoFromCollections } from "./collections";
import { videoName } from "./library-filters";

/**
 * Changes to a video: each field only when given; `null` clears the artist, the year, the
 * movement, the style or the key.
 */
export interface VideoChanges {
  readonly title?: string;
  readonly artist?: string | null;
  readonly year?: number | null;
  readonly movement?: string | null;
  readonly style?: string | null;
  readonly key?: string | null;
  readonly other_keys?: string[];
  readonly tags?: string[];
}

/** What the library can do to its videos, with the messages that tell how it went. */
export function useLibraryActions() {
  const { t } = useTranslation();
  const api = useApi();
  const platform = usePlatform();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const library = useSystemInfo().data?.library_id;
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["videos"] }),
    [queryClient],
  );
  const fail = useCallback(
    (title: string, error: unknown) =>
      toast.error(title, { description: error instanceof Error ? error.message : String(error) }),
    [],
  );

  return useMemo(
    () => ({
      /** Queues a YouTube video and shows the library, where its progress appears. */
      download: async (url: string): Promise<Video | null> => {
        try {
          const result = await api.POST("/videos/download", { body: { url } });
          const video = expectData(result);
          if (result.response.status === 200) {
            toast(t("library.downloadExists", { title: videoName(video) }));
          } else {
            toast.success(t("library.downloadQueued"));
          }
          await refresh();
          void navigate({ to: "/" });
          return video;
        } catch (error) {
          fail(t("library.downloadFailed"), error);
          return null;
        }
      },
      retry: async (video: Video) => {
        try {
          expectData(await api.POST("/videos/{id}/retry", { params: { path: { id: video.id } } }));
          await refresh();
        } catch (error) {
          fail(t("library.downloadFailed"), error);
        }
      },
      /** Deletes a video (stopping its download), and purges its cached queries and local references. */
      remove: async (video: Video) => {
        const result = await api.DELETE("/videos/{id}", { params: { path: { id: video.id } } });
        if (!result.response.ok) {
          const problem = result.error as Problem | undefined;
          fail(t("library.deleteFailed"), new ApiRequestError(result.response.status, problem));
          return;
        }
        if (library && lastVideoId(library) === video.id) forgetLastVideo(library);
        forgetHarmonySong(video.id);
        removeVideoFromCollections(video.id);
        removeSrsCardsForVideo(video.id);
        for (const key of [
          "videos",
          "harmony",
          "notes",
          "revisions",
          "pedals",
          "peaks",
          "attacks",
        ] as const) {
          queryClient.removeQueries({ queryKey: [key, video.id] });
        }
        toast(t("library.deleted", { title: videoName(video) }));
        await refresh();
      },
      edit: async (video: Video, changes: VideoChanges) => {
        try {
          expectData(
            await api.PATCH("/videos/{id}", {
              params: { path: { id: video.id } },
              body: changes,
            }),
          );
          await refresh();
        } catch (error) {
          fail(t("library.editFailed"), error);
        }
      },
      /** Asks for a PDF and gives it to the video as its sheet music, in place of the one it
       * had. */
      pickSheetMusic: async (video: Video) => {
        const path = await platform.pickPdfFile(t("sheetMusic.pickTitle"));
        if (!path) return;
        if (!path.toLowerCase().endsWith(".pdf")) {
          toast.error(t("sheetMusic.notPdf"));
          return;
        }
        try {
          expectData(
            await api.PUT("/videos/{id}/sheet-music", {
              params: { path: { id: video.id } },
              body: { path },
            }),
          );
          toast.success(t("sheetMusic.attached", { title: videoName(video) }));
          await refresh();
        } catch (error) {
          fail(t("sheetMusic.attachFailed"), error);
        }
      },
      removeSheetMusic: async (video: Video) => {
        try {
          expectData(
            await api.DELETE("/videos/{id}/sheet-music", {
              params: { path: { id: video.id } },
            }),
          );
          toast(t("sheetMusic.removed", { title: videoName(video) }));
          await refresh();
        } catch (error) {
          fail(t("sheetMusic.removeFailed"), error);
        }
      },
      /** Picks a `.mid` / `.musicxml` file and saves its notes as a new user revision. */
      importNotesFile: async (video: Video) => {
        const file = await pickNotesFile();
        if (!file) return;
        try {
          const notes = await parseNotesFile(file);
          if (notes.length === 0) {
            toast.error(t("notes.importEmpty"));
            return;
          }
          expectData(
            await api.POST("/videos/{id}/notes", {
              params: { path: { id: video.id } },
              body: { parent: video.notes_revision ?? null, notes },
            }),
          );
          toast.success(t("notes.imported", { count: notes.length, title: videoName(video) }));
          await Promise.all([
            refresh(),
            queryClient.invalidateQueries({ queryKey: ["notes", video.id] }),
            queryClient.invalidateQueries({ queryKey: ["revisions", video.id] }),
          ]);
        } catch (error) {
          fail(t("notes.importFailed"), error);
        }
      },
    }),
    [api, platform, t, refresh, navigate, fail, library, queryClient],
  );
}
