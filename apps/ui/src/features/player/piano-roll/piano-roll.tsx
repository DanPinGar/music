import type { Pedal, Video } from "@segno/api-client";
import { PencilIcon } from "lucide-react";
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
import { useCommandRegistry } from "@/commands/commands-context";
import { Button } from "@/components/ui/button";
import { formatTimecode } from "../navigation";
import { noteName } from "../notes";
import type { PlayerRuntime } from "../player-runtime";
import type { TimelineController } from "../timeline/timeline-controller";
import { useClockOrigin } from "../use-clock-origin";
import { isDoubtful } from "./edits";
import type { NoteEditor } from "./note-editor";
import { NoteEditorBar } from "./note-editor-bar";
import { PianoRollController } from "./piano-roll-controller";
import { loadPianoRollHeight, MIN_HEIGHT, savePianoRollHeight } from "./preference";
import { useRevisions } from "./use-note-editor";

const TIP_WIDTH = 176;

/**
 * The notes under the video, on the same stretch of the song as the timeline: scroll and zoom
 * it with the wheel like the timeline, click a note to play from it. Its top edge drags to make
 * it taller or shorter. In the editor (E), the notes are corrected on it, with the editor's
 * tools above.
 */
export function PianoRoll({
  video,
  videoRef,
  timeline,
  runtime,
  editor,
  keys,
  pedals,
  saving,
  onRestore,
}: {
  video: Video;
  videoRef: RefObject<HTMLVideoElement | null>;
  timeline: TimelineController;
  runtime: PlayerRuntime;
  editor: NoteEditor;
  /** The keyboard the notes were read from, when known. */
  keys: { readonly lowest: number; readonly highest: number } | null;
  /** The pedals heard in the sound, drawn along the bottom. */
  pedals: readonly Pedal[];
  saving: boolean;
  onRestore: (revision: number) => void;
}) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const origin = useClockOrigin(runtime.session);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const controller = useMemo(
    () =>
      new PianoRollController(
        () => videoRef.current,
        timeline,
        (time) => runtime.seek(time),
        editor,
      ),
    [videoRef, timeline, runtime, editor],
  );
  const editing = useSyncExternalStore(editor.subscribe, () => editor.getState().editing);
  const dirty = useSyncExternalStore(editor.subscribe, () => editor.getState().dirty);
  const revisions = useRevisions(video, editing);
  const [height, setHeight] = useState(loadPianoRollHeight);
  const heightRef = useRef(height);
  heightRef.current = height;
  const resize = useRef<{ startY: number; startHeight: number } | null>(null);
  const onResizeStart = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    resize.current = { startY: event.clientY, startHeight: heightRef.current };
  };
  const onResizeMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = resize.current;
    if (!start) return;
    // At most most of the window: the video keeps some room.
    const most = Math.max(MIN_HEIGHT, window.innerHeight * 0.6);
    const wanted = start.startHeight + start.startY - event.clientY;
    const next = Math.round(Math.min(Math.max(wanted, MIN_HEIGHT), most));
    heightRef.current = next;
    setHeight(next);
  };
  const onResizeEnd = () => {
    if (resize.current) {
      savePianoRollHeight(heightRef.current);
      resize.current = null;
    }
  };

  useEffect(() => controller.setKeys(keys), [controller, keys]);
  useEffect(() => controller.setPedals(pedals), [controller, pedals]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const detach = controller.attach(canvas);
    const element = videoRef.current;
    let frame = 0;
    const tick = () => {
      frame = 0;
      controller.frame();
      if (element && !element.paused && !element.ended) {
        frame = requestAnimationFrame(tick);
      }
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    const unsubscribeDraw = controller.subscribeDraw(schedule);
    const unsubscribeView = timeline.subscribeView(schedule);
    const unsubscribeEditor = editor.subscribe(schedule);
    const events = [
      "play",
      "playing",
      "pause",
      "seeking",
      "seeked",
      "loadedmetadata",
      "durationchange",
      "ended",
    ];
    for (const type of events) element?.addEventListener(type, schedule);
    schedule();
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      unsubscribeDraw();
      unsubscribeView();
      unsubscribeEditor();
      for (const type of events) element?.removeEventListener(type, schedule);
      detach();
    };
  }, [controller, videoRef, timeline, editor]);

  return (
    <div
      className="relative flex shrink-0 select-none flex-col border-t bg-neutral-950"
      style={{ height: height + (editing ? 36 : 0) }}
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
      {editing && (
        <NoteEditorBar
          editor={editor}
          revisions={revisions}
          saving={saving}
          onRestore={onRestore}
        />
      )}
      <div className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          role="img"
          aria-label={t("notes.pianoRoll")}
          className="block size-full cursor-pointer touch-none"
          data-testid="piano-roll"
        />
        {!editing && (
          <Button
            variant="secondary"
            size="xs"
            className="absolute top-1 right-1 opacity-80 hover:opacity-100"
            title={`${t("commands.editNotes")} (${registry.bindingsOf("notes.edit")[0] ?? ""})`}
            onClick={(event) => {
              event.currentTarget.blur();
              registry.execute("notes.edit");
            }}
            data-testid="note-edit"
          >
            <PencilIcon />
            {dirty ? t("notes.editor.editUnsaved") : t("notes.editor.edit")}
          </Button>
        )}
        <PianoRollTooltip controller={controller} origin={origin} />
      </div>
    </div>
  );
}

/** Leaf hover subscriber so moving the pointer over the roll doesn't re-render `NoteEditorBar`. */
function PianoRollTooltip({
  controller,
  origin,
}: {
  controller: PianoRollController;
  origin: number;
}) {
  const { t } = useTranslation();
  const hover = useSyncExternalStore(controller.subscribe, controller.getHover);
  if (!hover) return null;
  const note = hover.note;
  const left = Math.min(Math.max(hover.x - TIP_WIDTH / 2, 4), hover.width - TIP_WIDTH - 4);
  return (
    <div
      className="pointer-events-none absolute top-1 rounded-md border bg-black/85 px-2 py-1 font-mono text-xs text-white/90 shadow-lg"
      style={{ left, width: TIP_WIDTH }}
      data-testid="piano-roll-tip"
    >
      {note ? (
        <>
          <div>
            {noteName(note.pitch)}
            {note.hand && <span className="text-white/60"> · {t(`notes.hands.${note.hand}`)}</span>}
          </div>
          <div className="text-white/60">
            {formatTimecode(note.onset - origin, true)} · {(note.offset - note.onset).toFixed(1)} s
            {note.velocity !== null && ` · v${note.velocity}`}
          </div>
          {isDoubtful(note) && (
            <div className="text-amber-300">
              {t("notes.doubtful", { percent: Math.round(note.confidence * 100) })}
            </div>
          )}
          {note.sources.includes("user") && (
            <div className="text-white/60">{t("notes.editor.byUserNote")}</div>
          )}
        </>
      ) : (
        <div className="text-white/60">
          {noteName(hover.pitch)} · {formatTimecode(hover.time - origin, true)}
        </div>
      )}
    </div>
  );
}
