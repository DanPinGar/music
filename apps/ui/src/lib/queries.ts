import { type ApiClient, expectData, type Harmony, type Video } from "@segno/api-client";
import { queryOptions } from "@tanstack/react-query";

/**
 * Shared TanStack Query option factories for library videos and harmonic analyses so every tab
 * uses the same keys, fetchers and freshness settings.
 */

export function videosQuery(api: ApiClient) {
  return queryOptions<Video[]>({
    queryKey: ["videos"] as const,
    // Fresh on every visit: studying moves each video's position, and the core adds videos.
    staleTime: 0,
    queryFn: async () => expectData(await api.GET("/videos")),
  });
}

export function harmonyQuery(api: ApiClient, id: string | undefined) {
  return queryOptions<Harmony | null>({
    queryKey: ["harmony", id] as const,
    enabled: Boolean(id),
    staleTime: 60_000,
    queryFn: async () => {
      if (!id) return null;
      const result = await api.GET("/videos/{id}/harmony", {
        params: { path: { id } },
      });
      if (result.response.status === 404) return null;
      return expectData(result);
    },
  });
}
