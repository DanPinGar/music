import type { Notes } from "@segno/api-client";
import {
  type PointerEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { formatTimecode } from "../navigation";
import { noteName } from "../notes";
import type { PlayerRuntime } from "../player-runtime";
import type { TimelineController } from "../timeline/timeline-controller";
import { DOUBTFUL, PianoRollController } from "./piano-roll-controller";
import { loadPianoRollHeight, MIN_HEIGHT, savePianoRollHeight } from "./preference";

const TIP_WIDTH = 176;

/**
 * The transcribed notes under the video, on the same stretch of the song as the timeline:
 * scroll and zoom it with the wheel like the timeline, click a note to play from it. Its top
 * edge drags to make it taller or shorter.
 */
export function PianoRoll({
  videoRef,
  timeline,
  runtime,
  notes,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  timeline: TimelineController;
  runtime: PlayerRuntime;
  notes: Notes;
}) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controller = useMemo(
    () =>
      new PianoRollController(
        () => videoRef.current,
        timeline,
        (time) => runtime.seek(time),
      ),
    [videoRef, timeline, runtime],
  );
  const hover = useSyncExternalStore(controller.subscribe, controller.getHover);
  const [height, setHeight] = useState(loadPianoRollHeight);
  const resize = useRef<{ startY: number; startHeight: number } | null>(null);
  const onResizeStart = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    resize.current = { startY: event.clientY, startHeight: height };
  };
  const onResizeMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = resize.current;
    if (!start) return;
    // At most most of the window: the video keeps some room.
    const most = Math.max(MIN_HEIGHT, window.innerHeight * 0.6);
    const wanted = start.startHeight + start.startY - event.clientY;
    setHeight(Math.round(Math.min(Math.max(wanted, MIN_HEIGHT), most)));
  };
  const onResizeEnd = () => {
    if (resize.current) savePianoRollHeight(height);
    resize.current = null;
  };

  useEffect(() => controller.setNotes(notes.notes, notes.keys ?? null), [controller, notes]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const detach = controller.attach(canvas);
    let frame = 0;
    const loop = () => {
      controller.frame();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(frame);
      detach();
    };
  }, [controller]);

  const note = hover?.note ?? null;
  const left = hover
    ? Math.min(Math.max(hover.x - TIP_WIDTH / 2, 4), hover.width - TIP_WIDTH - 4)
    : 0;

  return (
    <div
      className="relative shrink-0 select-none border-t bg-neutral-950"
      style={{ height }}
      data-testid="piano-roll-panel"
    >
      <div
        aria-hidden="true"
        title={t("notes.resize")}
        className="absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize hover:bg-primary/30"
        onPointerDown={onResizeStart}
        onPointerMove={onResizeMove}
        onPointerUp={onResizeEnd}
        onPointerCancel={onResizeEnd}
        data-testid="piano-roll-resize"
      />
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t("notes.pianoRoll")}
        className="block size-full cursor-pointer touch-none"
        data-testid="piano-roll"
      />
      {hover && (
        <div
          className="pointer-events-none absolute top-1 rounded-md border bg-black/85 px-2 py-1 font-mono text-xs text-white/90 shadow-lg"
          style={{ left, width: TIP_WIDTH }}
          data-testid="piano-roll-tip"
        >
          {note ? (
            <>
              <div>
                {noteName(note.pitch)}
                {note.hand && (
                  <span className="text-white/60"> · {t(`notes.hands.${note.hand}`)}</span>
                )}
              </div>
              <div className="text-white/60">
                {formatTimecode(note.onset, true)} · {(note.offset - note.onset).toFixed(2)} s
              </div>
              {note.confidence < DOUBTFUL && (
                <div className="text-amber-300">
                  {t("notes.doubtful", { percent: Math.round(note.confidence * 100) })}
                </div>
              )}
            </>
          ) : (
            <div className="text-white/60">
              {noteName(hover.pitch)} · {formatTimecode(hover.time, true)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
