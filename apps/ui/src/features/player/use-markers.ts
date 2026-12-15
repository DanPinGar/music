import { expectData, type Marker, type MarkerChanges, type NewMarker } from "@segno/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApi } from "@/api/api-context";
import { type MarkerItem, toMarkerItems } from "./markers";

/** Tells apart markers added in the same millisecond (accepting all the suggested sections). */
let pendingCount = 0;

export interface MarkerActions {
  readonly items: readonly MarkerItem[];
  /** The markers have been read from the core (until then `items` is empty). */
  readonly loaded: boolean;
  add(marker: NewMarker): void;
  change(id: string, changes: MarkerChanges): void;
  remove(id: string): void;
}

/**
 * The video's markers, with changes shown at once (optimistically) and rolled back with a
 * message if the core refuses them.
 */
export function useMarkers(videoId: string): MarkerActions {
  const { t } = useTranslation();
  const api = useApi();
  const queryClient = useQueryClient();
  const key = useMemo(() => ["markers", videoId] as const, [videoId]);
  const path = { params: { path: { id: videoId } } };

  const query = useQuery({
    queryKey: key,
    queryFn: async () => expectData(await api.GET("/videos/{id}/markers", path)),
  });

  /** Applies `update` to the cached list now; returns how to undo it. */
  const optimistic = async (update: (markers: Marker[]) => Marker[]) => {
    await queryClient.cancelQueries({ queryKey: key });
    const before = queryClient.getQueryData<Marker[]>(key) ?? [];
    queryClient.setQueryData<Marker[]>(key, update(before));
    return { before };
  };
  const settle = {
    mutationKey: key,
    onError: (error: Error, _: unknown, context?: { before: Marker[] }) => {
      // Only roll back to the pre-mutation snapshot when no sibling mutation is still in flight,
      // so a single failure doesn't clobber concurrent successes; final invalidation reconciles.
      if (context && queryClient.isMutating({ mutationKey: key }) <= 1) {
        queryClient.setQueryData(key, context.before);
      }
      toast.error(t("markers.saveFailed"), { description: error.message });
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: key }) <= 1) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  };

  const add = useMutation({
    mutationFn: async (marker: NewMarker) =>
      expectData(await api.POST("/videos/{id}/markers", { ...path, body: marker })),
    onMutate: (marker: NewMarker) =>
      optimistic((markers) => [
        ...markers,
        {
          id: `pending-${Date.now()}-${++pendingCount}`,
          kind: marker.kind,
          start_ms: marker.start_ms,
          end_ms: marker.end_ms ?? null,
          label: marker.label ?? "",
          color: marker.color ?? null,
          created_at: "",
          updated_at: "",
        },
      ]),
    ...settle,
  });

  const change = useMutation({
    mutationFn: async ({ id, changes }: { id: string; changes: MarkerChanges }) =>
      expectData(
        await api.PUT("/videos/{id}/markers/{marker_id}", {
          params: { path: { id: videoId, marker_id: id } },
          body: changes,
        }),
      ),
    onMutate: ({ id, changes }) =>
      optimistic((markers) =>
        markers.map((marker) =>
          marker.id === id
            ? {
                ...marker,
                start_ms: changes.start_ms,
                end_ms: changes.end_ms ?? null,
                label: changes.label ?? "",
                color: changes.color ?? null,
              }
            : marker,
        ),
      ),
    ...settle,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const result = await api.DELETE("/videos/{id}/markers/{marker_id}", {
        params: { path: { id: videoId, marker_id: id } },
      });
      if (result.error !== undefined) expectData(result);
    },
    onMutate: (id: string) => optimistic((markers) => markers.filter((marker) => marker.id !== id)),
    ...settle,
  });

  const items = useMemo(() => toMarkerItems(query.data ?? []), [query.data]);
  const addMutate = add.mutate;
  const changeMutate = change.mutate;
  const removeMutate = remove.mutate;
  const addMarker = useCallback((marker: NewMarker) => addMutate(marker), [addMutate]);
  const changeMarker = useCallback(
    (id: string, changes: MarkerChanges) => changeMutate({ id, changes }),
    [changeMutate],
  );
  const removeMarker = useCallback((id: string) => removeMutate(id), [removeMutate]);

  return useMemo(
    () => ({
      items,
      loaded: query.isSuccess,
      add: addMarker,
      change: changeMarker,
      remove: removeMarker,
    }),
    [items, query.isSuccess, addMarker, changeMarker, removeMarker],
  );
}
