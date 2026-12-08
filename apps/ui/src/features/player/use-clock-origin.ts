import { useStore } from "zustand";
import type { SessionStore } from "./session";
import { clockOrigin } from "./trim";

/** Where the clock reads 0:00 for the video open (its trim's start), kept current. */
export function useClockOrigin(session: SessionStore): number {
  return useStore(session, (state) => clockOrigin(state.trim));
}
