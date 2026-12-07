let context: AudioContext | null = null;

/**
 * The player's one AudioContext (pages may only have a few), shared by the count-in, the
 * metronome and the piano; resumed whenever it is asked for, since browsers start it suspended
 * until the user has interacted with the page.
 */
export function audioContext(): AudioContext {
  context ??= new AudioContext({ latencyHint: "interactive" });
  if (context.state === "suspended") void context.resume();
  return context;
}

/**
 * Seconds from scheduling a sound at the context's current time to hearing it: the context's
 * own buffering plus the output device's.
 */
export function outputDelay(context: AudioContext): number {
  return (context.baseLatency || 0) + (context.outputLatency || 0);
}
