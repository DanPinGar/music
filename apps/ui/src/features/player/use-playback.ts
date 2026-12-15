import { type RefObject, useEffect, useState } from "react";

export interface Playback {
  /** Current position in seconds. */
  readonly time: number;
  /** Length in seconds; 0 until the metadata has loaded. */
  readonly duration: number;
  readonly paused: boolean;
  readonly rate: number;
}

const INITIAL: Playback = { time: 0, duration: 0, paused: true, rate: 1 };

/**
 * Follows a video element: the position is refreshed every animation frame while playing
 * and on every jump while paused. Use it in small components, since they re-render often.
 */
export function usePlayback(ref: RefObject<HTMLVideoElement | null>, enabled = true): Playback {
  const [playback, setPlayback] = useState(INITIAL);

  useEffect(() => {
    const video = ref.current;
    if (!video || !enabled) return;
    let frame = 0;
    const read = () =>
      setPlayback({
        time: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        paused: video.paused,
        rate: video.playbackRate,
      });
    const tick = () => {
      frame = 0;
      read();
      if (!video.paused && !video.ended) frame = requestAnimationFrame(tick);
    };
    const sync = () => {
      if (frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      read();
      if (!video.paused && !video.ended) frame = requestAnimationFrame(tick);
    };
    const events = [
      "play",
      "playing",
      "pause",
      "ended",
      "seeked",
      "seeking",
      "ratechange",
      "loadedmetadata",
      "durationchange",
    ];
    for (const event of events) video.addEventListener(event, sync);
    sync();
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      for (const event of events) video.removeEventListener(event, sync);
    };
  }, [ref, enabled]);

  return playback;
}

/** Tracks only whether the video is paused (zero RAF ticks). */
export function usePlaybackPaused(ref: RefObject<HTMLVideoElement | null>): boolean {
  const [paused, setPaused] = useState(true);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const sync = () => setPaused(video.paused);
    const events = ["play", "playing", "pause", "ended", "emptied"];
    for (const event of events) video.addEventListener(event, sync);
    sync();
    return () => {
      for (const event of events) video.removeEventListener(event, sync);
    };
  }, [ref]);
  return paused;
}

/** Tracks only playback rate (zero RAF ticks). */
export function usePlaybackRate(ref: RefObject<HTMLVideoElement | null>): number {
  const [rate, setRate] = useState(1);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const sync = () => setRate(video.playbackRate);
    const events = ["ratechange", "loadedmetadata", "emptied"];
    for (const event of events) video.addEventListener(event, sync);
    sync();
    return () => {
      for (const event of events) video.removeEventListener(event, sync);
    };
  }, [ref]);
  return rate;
}

/** Tracks only media duration in seconds (zero RAF ticks). */
export function usePlaybackDuration(ref: RefObject<HTMLVideoElement | null>): number {
  const [duration, setDuration] = useState(0);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const sync = () => setDuration(Number.isFinite(video.duration) ? video.duration : 0);
    const events = ["loadedmetadata", "durationchange", "emptied"];
    for (const event of events) video.addEventListener(event, sync);
    sync();
    return () => {
      for (const event of events) video.removeEventListener(event, sync);
    };
  }, [ref]);
  return duration;
}
