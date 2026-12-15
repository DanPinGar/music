import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useApi } from "@/api/api-context";
import type { PlayerRuntime } from "./player-runtime";
import { preferredStepSeconds } from "./session";
import type { TimelineController } from "./timeline/timeline-controller";
import { fromApi, type StudyState, toApi } from "./video-state";

/** Saves at most this often (ms) while things change, and while playing. */
const SAVE_EVERY = 1000;
const SAVE_WHILE_PLAYING = 5000;

/**
 * Reopens the video where it was left (position, speed, the arrows' step, zoom, beat grid,
 * loop, practice settings and trim) and saves changes from then on, including when the player
 * closes.
 */
export function useVideoState(
  videoId: string,
  runtime: PlayerRuntime,
  timeline: TimelineController,
) {
  const api = useApi();
  const queryClient = useQueryClient();

  useEffect(() => {
    const video = runtime.video();
    if (!video) return;
    const { session } = runtime;
    const path = { params: { path: { id: videoId } } };
    let cancelled = false;
    let dirty = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let onLoadedMetadata: (() => void) | null = null;

    const current = (): StudyState => {
      const state = session.getState();
      return {
        position: video.currentTime,
        speed: video.playbackRate,
        stepUnit: state.stepUnit,
        stepSeconds: state.stepSeconds,
        view: timeline.view,
        grid: state.grid,
        loop: state.loop,
        practice: state.practice,
        trim: state.trim,
        songStart: state.songStart,
      };
    };
    const save = (options?: { keepalive?: boolean }) => {
      if (timer) clearTimeout(timer);
      timer = null;
      dirty = false;
      if (!session.getState().restored) return undefined;
      return api
        .PUT("/videos/{id}/state", {
          ...path,
          body: toApi(current()),
          ...(options?.keepalive ? { keepalive: true } : {}),
        })
        .catch((error: unknown) => {
          if (!options?.keepalive) {
            console.warn("Could not save video study state:", error);
          }
        });
    };
    const schedule = () => {
      dirty = true;
      timer ??= setTimeout(() => {
        void save();
      }, SAVE_EVERY);
    };

    const restore = (state: StudyState) => {
      session.setState({
        stepUnit: state.stepUnit,
        stepSeconds: state.stepSeconds ?? preferredStepSeconds(),
        grid: state.grid,
        loop: state.loop,
        practice: state.practice,
        trim: state.trim,
        songStart: state.songStart,
        restored: true,
      });
      if (state.view) timeline.setView(state.view);
      const place = () => {
        runtime.seek(state.position, { record: false });
        video.playbackRate = state.speed;
      };
      if (video.readyState >= 1) place();
      else {
        onLoadedMetadata = () => {
          onLoadedMetadata = null;
          if (!cancelled) place();
        };
        video.addEventListener("loadedmetadata", onLoadedMetadata, { once: true });
      }
    };
    void api.GET("/videos/{id}/state", path).then(
      (result) => {
        if (cancelled) return;
        if (result.data) restore(fromApi(result.data));
        else session.setState({ restored: true });
      },
      () => {
        if (!cancelled) session.setState({ restored: true });
      },
    );

    const unsubscribe = session.subscribe((state, previous) => {
      if (
        state.grid !== previous.grid ||
        state.loop !== previous.loop ||
        state.practice !== previous.practice ||
        state.trim !== previous.trim ||
        state.songStart !== previous.songStart ||
        state.stepUnit !== previous.stepUnit ||
        state.stepSeconds !== previous.stepSeconds
      ) {
        schedule();
      }
    });
    const unsubscribeView = timeline.subscribeView(schedule);
    const events = ["pause", "seeked", "ratechange"] as const;
    for (const event of events) video.addEventListener(event, schedule);
    const onPageHide = () => {
      if (dirty) void save({ keepalive: true });
    };
    window.addEventListener("pagehide", onPageHide);
    const whilePlaying = setInterval(() => {
      if (!video.paused) schedule();
    }, SAVE_WHILE_PLAYING);

    return () => {
      cancelled = true;
      clearInterval(whilePlaying);
      if (onLoadedMetadata) {
        video.removeEventListener("loadedmetadata", onLoadedMetadata);
        onLoadedMetadata = null;
      }
      window.removeEventListener("pagehide", onPageHide);
      for (const event of events) video.removeEventListener(event, schedule);
      unsubscribe();
      unsubscribeView();
      // The library shows where the video was left and its trim's length: once saved, it
      // reads them again.
      void save()?.then(() => queryClient.invalidateQueries({ queryKey: ["videos"], exact: true }));
    };
  }, [api, queryClient, videoId, runtime, timeline]);
}
