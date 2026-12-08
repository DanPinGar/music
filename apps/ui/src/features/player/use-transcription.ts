import { expectData, type Notes, type Pedal, type Video } from "@segno/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApi } from "@/api/api-context";

/** The video's newest notes, once it has some; refetched when a new revision appears. */
export function useNotes(video: Video): Notes | null {
  const api = useApi();
  const revision = video.notes_revision ?? null;
  const query = useQuery({
    queryKey: ["notes", video.id, revision],
    queryFn: async () =>
      expectData(
        await api.GET("/videos/{id}/notes", {
          params: { path: { id: video.id }, query: { revision: revision ?? undefined } },
        }),
      ),
    enabled: revision !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return query.data ?? null;
}

/** Whether the video's newest transcription is queued or running. */
export function isTranscribing(video: Video): boolean {
  const status = video.transcription?.status;
  return status === "queued" || status === "running";
}

/** Starting the video's transcription, and cancelling it. */
export function useTranscription(video: Video) {
  const api = useApi();
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["videos"] });
  const start = useMutation({
    mutationFn: async () =>
      expectData(
        await api.POST("/videos/{id}/pipelines", {
          params: { path: { id: video.id } },
          body: { pipeline: "transcription" },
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

const NO_PEDALS: readonly Pedal[] = [];

/** The pedals heard by the video's newest transcription that listened to its sound. */
export function usePedals(video: Video): readonly Pedal[] {
  const api = useApi();
  const revision = video.notes_revision ?? null;
  const query = useQuery({
    queryKey: ["pedals", video.id, video.transcription?.id ?? null, revision],
    queryFn: async () =>
      expectData(await api.GET("/videos/{id}/pedals", { params: { path: { id: video.id } } }))
        .pedals,
    enabled: revision !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return query.data ?? NO_PEDALS;
}
