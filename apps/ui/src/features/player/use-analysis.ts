import { type Analysis, expectData, type Video } from "@segno/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { useApi } from "@/api/api-context";

const STORAGE_KEY = "segno.analysis";

/** Whether the video's newest analysis is queued or running. */
export function isAnalyzing(video: Video): boolean {
  const status = video.analysis?.status;
  return status === "queued" || status === "running";
}

/** What the video's newest done analysis found, once there is one. */
export function useAnalysis(video: Video): Analysis | null {
  const api = useApi();
  const job = video.analysis?.status === "done" ? video.analysis.id : null;
  const query = useQuery({
    queryKey: ["analysis", video.id, job],
    queryFn: async () =>
      expectData(await api.GET("/videos/{id}/analysis", { params: { path: { id: video.id } } })),
    enabled: job !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return query.data ?? null;
}

/** Starting the analysis of the video's sound (beats, bars and sections), and cancelling it. */
export function useAnalyze(video: Video) {
  const api = useApi();
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["videos"] });
  const start = useMutation({
    mutationFn: async () =>
      expectData(
        await api.POST("/videos/{id}/pipelines", {
          params: { path: { id: video.id } },
          body: { pipeline: "analysis" },
        }),
      ),
    onSettled: refresh,
  });
  const cancel = useMutation({
    mutationFn: async (job: string) => {
      const result = await api.DELETE("/jobs/{id}", { params: { path: { id: job } } });
      if (result.error !== undefined) expectData(result);
    },
    onSettled: refresh,
  });
  return { start, cancel };
}

/** What the player did with each video's analyses, in this browser. */
interface Remembered {
  /** The analysis job whose grid was offered (applied, or left for the user to apply). */
  readonly handled?: string;
  /** The suggested sections dismissed, by `suggestionKey`, for the `handled` job. */
  readonly dismissed?: readonly string[];
}

function load(video: string): Remembered {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof stored !== "object" || stored === null) return {};
    const entry: unknown = (stored as Record<string, unknown>)[video];
    return typeof entry === "object" && entry !== null ? (entry as Remembered) : {};
  } catch {
    return {};
  }
}

function save(video: string, entry: Remembered): void {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    const all = typeof stored === "object" && stored !== null ? stored : {};
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...all, [video]: entry }));
  } catch {
    // Storage unavailable: remembered for this session only.
  }
}

/** Whether the grid of analysis `job` was already offered for the video. */
export function wasHandled(video: string, job: string): boolean {
  return load(video).handled === job;
}

/** Remembers that the grid of analysis `job` was offered; a new job forgets the dismissals. */
export function markHandled(video: string, job: string): void {
  const entry = load(video);
  if (entry.handled !== job) save(video, { handled: job, dismissed: [] });
}

/** The suggested sections the user dismissed for the video's newest analysis. */
export function useDismissedSections(video: string, job: string | null) {
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => {
    const entry = load(video);
    return new Set(job !== null && entry.handled === job ? (entry.dismissed ?? []) : []);
  });
  const [shownFor, setShownFor] = useState(job);
  if (shownFor !== job) {
    setShownFor(job);
    const entry = load(video);
    setDismissed(new Set(job !== null && entry.handled === job ? (entry.dismissed ?? []) : []));
  }
  const dismiss = useCallback(
    (keys: readonly string[]) => {
      setDismissed((current) => {
        const next = new Set([...current, ...keys]);
        if (job !== null) save(video, { handled: job, dismissed: [...next] });
        return next;
      });
    },
    [video, job],
  );
  return { dismissed, dismiss };
}
