import { expectData } from "@segno/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useApi } from "@/api/api-context";

/**
 * The analysis engine (installed, missing, being installed), followed every second while it
 * installs. When it becomes ready, what depends on it is fetched again: the system info that
 * says transcription is available.
 */
export function useEngine() {
  const api = useApi();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["engine"],
    queryFn: async () => expectData(await api.GET("/engine")),
    refetchInterval: (query) => (query.state.data?.state === "installing" ? 1_000 : false),
  });
  const state = query.data?.state;
  const previous = useRef(state);
  useEffect(() => {
    if (previous.current !== undefined && previous.current !== state && state === "ready") {
      void queryClient.invalidateQueries({ queryKey: ["system"] });
    }
    previous.current = state;
  }, [state, queryClient]);
  return query;
}

/** Installs the analysis engine in the background. */
export function useInstallEngine() {
  const api = useApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => expectData(await api.POST("/engine/install")),
    onSuccess: (engine) => queryClient.setQueryData(["engine"], engine),
  });
}
