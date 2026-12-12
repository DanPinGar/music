import { expectData, type Harmony } from "@segno/api-client";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useApi } from "@/api/api-context";
import type { SongMeta } from "@/features/history/match";
import type { AnalysedSong } from "./occurrences";

/** The analyses loaded, in the songs' order (re-made only when one of them changes). */
function combine(results: readonly { data?: Harmony | null; isPending: boolean }[]) {
  return {
    data: results.map((result) => result.data ?? null),
    pending: results.some((result) => result.isPending),
  };
}

/**
 * The songs of the library that have an analysis, with it, once all are loaded, plus every song
 * of the library (for historical metadata questions): what the Theory tab looks through for
 * examples and the Exams tab asks about.
 */
export function useAnalysedSongs(): {
  songs: readonly AnalysedSong[];
  videos: readonly SongMeta[];
  pending: boolean;
} {
  const api = useApi();
  const videos = useQuery({
    queryKey: ["videos"],
    queryFn: async () => expectData(await api.GET("/videos")),
  });
  const all = videos.data ?? [];
  const analysed = useMemo(() => all.filter((video) => video.has_harmony), [all]);
  const harmonies = useQueries({
    queries: analysed.map((video) => ({
      // The analysis tab reads each song's analysis under the same key.
      queryKey: ["harmony", video.id],
      queryFn: async () => {
        const result = await api.GET("/videos/{id}/harmony", {
          params: { path: { id: video.id } },
        });
        if (result.response.status === 404) return null;
        return expectData(result);
      },
    })),
    combine,
  });
  const pending = videos.isPending || harmonies.pending;
  const songs = useMemo(
    () =>
      analysed.flatMap((video, index): AnalysedSong[] => {
        const harmony = harmonies.data[index];
        return harmony
          ? [
              {
                id: video.id,
                title: video.title,
                key: video.key ?? null,
                artist: video.artist,
                year: video.year,
                movement: video.movement,
                style: video.style,
                harmony,
              },
            ]
          : [];
      }),
    [analysed, harmonies.data],
  );
  return { songs, videos: all, pending };
}
