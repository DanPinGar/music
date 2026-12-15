import type { Harmony } from "@segno/api-client";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useApi } from "@/api/api-context";
import type { SongMeta } from "@/features/history/match";
import { harmonyQuery, videosQuery } from "@/lib/queries";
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
 *
 * Pass `{ enabled: false }` to keep library metadata available while deferring per-song harmonic
 * analysis fetches until needed.
 */
export function useAnalysedSongs(options?: { readonly enabled?: boolean }): {
  songs: readonly AnalysedSong[];
  videos: readonly SongMeta[];
  pending: boolean;
} {
  const enabled = options?.enabled ?? true;
  const api = useApi();
  const videos = useQuery(videosQuery(api));
  const all = videos.data ?? [];
  const analysed = useMemo(() => all.filter((video) => video.has_harmony), [all]);
  const harmonies = useQueries({
    queries: enabled ? analysed.map((video) => harmonyQuery(api, video.id)) : [],
    combine,
  });
  const pending = videos.isPending || (enabled && harmonies.pending);
  const songs = useMemo(
    () =>
      enabled
        ? analysed.flatMap((video, index): AnalysedSong[] => {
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
          })
        : [],
    [enabled, analysed, harmonies.data],
  );
  return { songs, videos: all, pending };
}
