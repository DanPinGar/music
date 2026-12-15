import { type BeatGrid, beatPosition, beatTime, mergeTaps, snapTaps } from "./beat-grid";
import { NavigationHistory } from "./history";
import { launchTime, type PendingLaunch, quantizedTime } from "./launch";
import { type Loop, mustWrap, preRollDuration, preRollStart, trainerSpeed } from "./loop";
import type { MarkerItem } from "./markers";
import { type CountIn, countIn } from "./metronome";
import type { SessionStore } from "./session";
import { type Bounds, playable } from "./trim";

/** Without a beat grid, a pre-roll or count-in beat lasts this long (120 bpm). */
const DEFAULT_BEAT = 0.5;
/** A tap more than this after the previous one (in the music) starts a new run of taps. */
const TAP_RUN_GAP = 2;
/** Play pressed this close to the trim's end starts again from its start. */
const AT_END = 0.01;
/** A loop wrap or a jump waiting for its bar is timed with a timer once this close (seconds of
 * music): a frame is too coarse. */
const LOOKAHEAD = 0.06;
const LOOP_GAPS_KEPT = 20;

export interface SeekOptions {
  /** Keep the seek out of the navigation history (loop wraps, returning to a start…). */
  readonly record?: boolean;
}

export interface LaunchOptions {
  /** Start playback from there when paused (a click in the timeline's ruler). */
  readonly play?: boolean;
  /** Apply the configured pre-roll beats before the target when jumping while paused. */
  readonly preRoll?: boolean;
}

export interface PlayerRuntimeOptions {
  /** True while the user is scrubbing the timeline with audio grains. */
  readonly isScrubbing?: () => boolean;
  /** Current metronome volume (0–1) used for count-in clicks. */
  readonly countInVolume?: () => number;
}

/**
 * The player's moving parts outside React: seeks (and the history they feed), jumps to markers
 * in time with the music, playback with count-in, pre-roll and return-on-pause, the loop, the
 * trim and tap tempo. Commands, the timeline and the UI all go through it.
 */
export class PlayerRuntime {
  readonly session: SessionStore;
  readonly history = new NavigationHistory();
  readonly #video: () => HTMLVideoElement | null;
  readonly #isScrubbing: () => boolean;
  readonly #countInVolume: () => number;
  #fps = 30;
  #duration = 0;
  #attacks: readonly number[] | null = null;
  #markers: readonly MarkerItem[] = [];
  /** The position before the current seek: where a jump starts from. */
  #stable = 0;
  #suppress = false;
  /** Where the last playback started (for return-on-pause). */
  #playedFrom: number | null = null;
  #countIn: CountIn | null = null;
  #wrapTimer: ReturnType<typeof setTimeout> | null = null;
  #launchTimer: ReturnType<typeof setTimeout> | null = null;
  #vfcHandle: number | null = null;
  #vfcVideo: HTMLVideoElement | null = null;
  #wrappedAt: number | null = null;
  #tapBase: BeatGrid | null = null;
  #taps: number[] = [];
  /** Milliseconds from each loop wrap to the first frame shown after it. */
  readonly loopGaps: number[] = [];

  constructor(
    video: () => HTMLVideoElement | null,
    session: SessionStore,
    options: PlayerRuntimeOptions = {},
  ) {
    this.#video = video;
    this.session = session;
    this.#isScrubbing = options.isScrubbing ?? (() => false);
    this.#countInVolume = options.countInVolume ?? (() => 1);
  }

  video(): HTMLVideoElement | null {
    return this.#video();
  }

  get fps(): number {
    return this.#fps;
  }

  get duration(): number {
    const video = this.#video();
    return video && Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : this.#duration;
  }

  /** The part of the video that plays: the trim, or all of it. */
  bounds(): Bounds {
    return playable(this.session.getState().trim, this.duration);
  }

  get attacks(): readonly number[] | null {
    return this.#attacks;
  }

  get markers(): readonly MarkerItem[] {
    return this.#markers;
  }

  setMedia(duration: number, fps: number): void {
    this.#duration = duration;
    this.#fps = fps > 0 ? fps : 30;
  }

  setAttacks(times: readonly number[] | null): void {
    this.#attacks = times;
  }

  setMarkers(items: readonly MarkerItem[]): void {
    this.#markers = items;
  }

  /** Current position, in seconds. */
  time(): number {
    return this.#video()?.currentTime ?? 0;
  }

  playing(): boolean {
    const video = this.#video();
    return video !== null && !video.paused && !this.#isScrubbing();
  }

  /** Goes to `time` at once (inside the trim), dropping any jump waiting for its bar. */
  seek(time: number, options: SeekOptions = {}): void {
    this.#cancelLaunch();
    this.#jump(time, options);
  }

  /**
   * Goes to `time` as Ableton Live launches a locator: while playing, at the next beat, bar or
   * phrase of the beat grid (the session's `quantize`), so playback lands there in time; at
   * once when paused or without a grid. A later launch replaces a waiting one.
   */
  launch(time: number, options: LaunchOptions = {}): void {
    const video = this.#video();
    if (!video) return;
    if (video.paused) {
      const { practice, grid } = this.session.getState();
      const target =
        options.preRoll && practice.preRollBeats > 0
          ? preRollStart(time, practice.preRollBeats, grid, this.bounds().start)
          : time;
      this.seek(target);
      if (options.play && !this.#countIn) this.togglePlay({ here: true });
      return;
    }
    const { grid, quantize } = this.session.getState();
    const at = launchTime(grid, video.currentTime, quantize);
    if (at === null || at >= this.bounds().end) {
      this.seek(time);
      return;
    }
    this.#clearLaunchTimer();
    this.session.setState({ launch: { at, to: time } });
  }

  /** Where Play starts from: the song start's marker, if there is one. */
  songStartTime(): number | null {
    const id = this.session.getState().songStart;
    const marker = id ? this.#markers.find((item) => item.id === id) : undefined;
    if (!marker) return null;
    const { start, end } = this.bounds();
    return Math.min(Math.max(marker.start, start), end);
  }

  /** Where the next or previous marker is counted from: a waiting jump's target, or the playhead. */
  target(): number {
    return this.session.getState().launch?.to ?? this.time();
  }

  /** Where a marker set now goes: the playhead, or while playing its nearest beat or bar. */
  markerTime(): number {
    const time = this.time();
    if (!this.playing()) return time;
    const { grid, quantize } = this.session.getState();
    const { start, end } = this.bounds();
    return Math.min(Math.max(quantizedTime(grid, time, quantize), start), end);
  }

  #jump(time: number, options: SeekOptions = {}): void {
    const video = this.#video();
    if (!video) return;
    const { start, end } = this.bounds();
    const target = Math.min(Math.max(time, start), end);
    if (target === video.currentTime) return;
    if (options.record === false) this.#suppress = true;
    video.currentTime = target;
  }

  #cancelLaunch(): void {
    this.#clearLaunchTimer();
    if (this.session.getState().launch) this.session.setState({ launch: null });
  }

  #clearLaunchTimer(): void {
    if (this.#launchTimer) clearTimeout(this.#launchTimer);
    this.#launchTimer = null;
  }

  /** The waiting jump's moment has come (or the loop's end, before it). */
  #fireLaunch(video: HTMLVideoElement, launch: PendingLaunch): void {
    this.#clearLaunchTimer();
    this.session.setState({ launch: null });
    video.dataset.launchedAt = video.currentTime.toFixed(3);
    this.#stable = launch.to;
    this.#jump(launch.to);
  }

  /**
   * Space: play (after the pre-roll and count-in) or pause (and return, if asked to). With a
   * song start (Ableton Live's), playing starts from its marker unless `here` (Shift+Space,
   * Ableton's "continue").
   */
  togglePlay(options: { readonly here?: boolean } = {}): void {
    const video = this.#video();
    if (!video) return;
    if (this.#countIn) {
      this.#cancelCountIn();
      return;
    }
    if (!video.paused) {
      video.pause();
      this.#cancelLaunch();
      const from = this.#playedFrom;
      if (this.session.getState().returnOnPause && from !== null)
        this.seek(from, { record: false });
      return;
    }
    const { loop, practice, grid, trim } = this.session.getState();
    const songStart = options.here ? null : this.songStartTime();
    if (songStart !== null) {
      this.seek(songStart);
    } else if (trim && video.currentTime >= this.bounds().end - AT_END) {
      // At the trim's end, as at the video's, playing starts again from the start.
      this.seek(this.bounds().start, { record: false });
    }
    this.#playedFrom = video.currentTime;
    if (
      loop?.enabled &&
      practice.preRollBeats > 0 &&
      Math.abs(video.currentTime - loop.start) < 0.05
    ) {
      this.seek(loop.start - this.preRollSeconds(loop), { record: false });
    }
    if (!practice.countIn) {
      this.#play(video);
      return;
    }
    const beats = grid?.beatsPerBar ?? 4;
    const count = countIn(beats, this.#beatLength(grid, video.currentTime), this.#countInVolume());
    this.#countIn = count;
    this.session.setState({ countingIn: true });
    void count.done.then((completed) => {
      if (this.#countIn === count) {
        this.#countIn = null;
        this.session.setState({ countingIn: false });
      }
      if (completed) this.#play(video);
    });
  }

  #cancelCountIn(): void {
    const active = this.#countIn;
    if (!active) return;
    this.#countIn = null;
    this.session.setState({ countingIn: false });
    active.cancel();
  }

  #clearWrapTimer(): void {
    if (this.#wrapTimer) clearTimeout(this.#wrapTimer);
    this.#wrapTimer = null;
  }

  #cancelVideoFrameCallback(): void {
    if (
      this.#vfcHandle !== null &&
      this.#vfcVideo &&
      typeof this.#vfcVideo.cancelVideoFrameCallback === "function"
    ) {
      this.#vfcVideo.cancelVideoFrameCallback(this.#vfcHandle);
    }
    this.#vfcHandle = null;
    this.#vfcVideo = null;
  }

  /** Seconds of pre-roll before `target` (a loop or locator timestamp). */
  preRollSeconds(target: Loop | number): number {
    const { practice, grid } = this.session.getState();
    const at = typeof target === "number" ? target : target.start;
    return preRollDuration(at, practice.preRollBeats, grid);
  }

  /** T: one tap on the beat. A run of taps replaces the grid's beats where it was tapped. */
  tap(): void {
    const video = this.#video();
    if (!video) return;
    const time = video.currentTime;
    const last = this.#taps.at(-1);
    if (last === undefined || time <= last || time - last > TAP_RUN_GAP) {
      this.#tapBase = this.session.getState().grid;
      this.#taps = [];
    }
    this.#taps.push(time);
    const grid = mergeTaps(this.#tapBase, snapTaps(this.#taps, this.#attacks));
    if (grid) this.session.setState({ grid });
  }

  /** Starts following the video; returns a function that stops. */
  start(): () => void {
    const video = this.#video();
    if (!video) return () => {};
    this.#stable = video.currentTime;
    let frame = 0;
    const stopLoop = () => {
      if (frame !== 0) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    };
    const loop = () => {
      frame = 0;
      this.#tick(video);
      if (!video.paused && !video.ended && !this.#isScrubbing()) {
        frame = requestAnimationFrame(loop);
      }
    };
    const startLoop = () => {
      if (frame === 0 && !video.paused && !video.ended && !this.#isScrubbing()) {
        frame = requestAnimationFrame(loop);
      }
    };
    const onSeeking = () => {
      if (this.#suppress) {
        this.#suppress = false;
        return;
      }
      this.history.noteSeek(this.#stable, video.currentTime, performance.now());
    };
    const onSeeked = () => {
      if (!video.seeking && !this.#isScrubbing()) {
        this.#stable = video.currentTime;
      }
      startLoop();
    };
    const onPlay = () => {
      if (this.#isScrubbing()) return;
      startLoop();
    };
    const onPauseOrEnd = () => {
      stopLoop();
      this.#clearWrapTimer();
      if (this.session.getState().launch) this.#cancelLaunch();
      if (!video.seeking && !this.#isScrubbing()) {
        this.#stable = video.currentTime;
      }
    };
    video.addEventListener("seeking", onSeeking);
    video.addEventListener("seeked", onSeeked);
    video.addEventListener("loadedmetadata", onSeeked);
    video.addEventListener("play", onPlay);
    video.addEventListener("playing", onPlay);
    video.addEventListener("pause", onPauseOrEnd);
    video.addEventListener("ended", onPauseOrEnd);
    // A new trim takes the playhead inside it.
    const unsubscribe = this.session.subscribe((state, previous) => {
      if (state.trim === previous.trim) return;
      const { start, end } = this.bounds();
      if (video.currentTime < start || video.currentTime > end) {
        this.seek(video.currentTime, { record: false });
      }
    });
    startLoop();
    return () => {
      stopLoop();
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("loadedmetadata", onSeeked);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("playing", onPlay);
      video.removeEventListener("pause", onPauseOrEnd);
      video.removeEventListener("ended", onPauseOrEnd);
      unsubscribe();
      this.#cancelCountIn();
      this.#clearWrapTimer();
      this.#clearLaunchTimer();
      this.#cancelVideoFrameCallback();
    };
  }

  #play(video: HTMLVideoElement): void {
    // play() rejects when a later pause() interrupts it; nothing to report then.
    video.play().catch(() => {});
  }

  #beatLength(grid: BeatGrid | null, time: number): number {
    if (!grid) return DEFAULT_BEAT;
    const index = Math.floor(beatPosition(grid, time));
    return beatTime(grid, index + 1) - beatTime(grid, index);
  }

  #tick(video: HTMLVideoElement): void {
    if (video.seeking || this.#isScrubbing()) return;
    const time = video.currentTime;
    const { loop, trim, launch } = this.session.getState();
    if (launch && video.paused) {
      this.#cancelLaunch();
    } else if (launch) {
      if (time >= launch.at - 0.004) {
        this.#fireLaunch(video, launch);
        return;
      }
      const remaining = launch.at - time;
      if (remaining <= LOOKAHEAD && !this.#launchTimer) {
        const delay = (remaining / video.playbackRate) * 1000 - 2;
        this.#launchTimer = setTimeout(
          () => {
            this.#launchTimer = null;
            const current = this.session.getState().launch;
            if (
              current &&
              !video.paused &&
              !this.#isScrubbing() &&
              video.currentTime >= current.at - 0.008
            ) {
              this.#fireLaunch(video, current);
            }
          },
          Math.max(0, delay),
        );
      }
    }
    // Check loop wrap BEFORE trim-end pause so a loop whose end equals trim.end wraps cleanly.
    if (loop?.enabled && !video.paused) {
      const preRoll = this.preRollSeconds(loop);
      if (mustWrap(loop, this.#stable, time, preRoll)) {
        this.#wrap(video, loop, preRoll);
        return;
      }
      // A frame is too coarse to wrap on time: finish the last stretch with a timer.
      const remaining = loop.end - time;
      const inside = time >= loop.start - preRoll - 0.05;
      if (inside && remaining > 0 && remaining <= LOOKAHEAD && !this.#wrapTimer) {
        const delay = (remaining / video.playbackRate) * 1000 - 2;
        this.#wrapTimer = setTimeout(
          () => {
            this.#wrapTimer = null;
            const current = this.session.getState().loop;
            if (
              current?.enabled &&
              !video.paused &&
              !this.#isScrubbing() &&
              video.currentTime >= current.end - 0.008
            ) {
              this.#wrap(video, current, this.preRollSeconds(current));
            }
          },
          Math.max(0, delay),
        );
      }
    }
    // Playback stops at the trim's end, as at the video's.
    if (trim && !video.paused && time >= this.bounds().end) {
      video.pause();
      this.#cancelLaunch();
      this.#jump(this.bounds().end, { record: false });
      this.#stable = this.bounds().end;
      return;
    }
    this.#stable = time;
  }

  #wrap(video: HTMLVideoElement, loop: Loop, preRoll: number): void {
    this.#clearWrapTimer();
    // A jump waiting for a bar after the loop's end happens there instead of the wrap.
    const launch = this.session.getState().launch;
    if (launch) {
      this.#fireLaunch(video, launch);
      return;
    }
    const repetitions = this.session.getState().repetitions + 1;
    const { trainer } = this.session.getState().practice;
    this.session.setState({ repetitions });
    if (trainer) video.playbackRate = trainerSpeed(trainer, repetitions);
    this.#wrappedAt = performance.now();
    const target = Math.max(0, loop.start - preRoll);
    this.#stable = target;
    this.#jump(target, { record: false });
    this.#cancelVideoFrameCallback();
    if (typeof video.requestVideoFrameCallback === "function") {
      this.#vfcVideo = video;
      this.#vfcHandle = video.requestVideoFrameCallback(() => {
        this.#vfcHandle = null;
        this.#vfcVideo = null;
        if (this.#wrappedAt === null) return;
        this.loopGaps.push(Math.round(performance.now() - this.#wrappedAt));
        if (this.loopGaps.length > LOOP_GAPS_KEPT) this.loopGaps.shift();
        video.dataset.loopGaps = this.loopGaps.join(",");
        this.#wrappedAt = null;
      });
    } else {
      this.#wrappedAt = null;
    }
  }
}
