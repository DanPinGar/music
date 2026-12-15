import type { Hand, NoteRevision } from "@segno/api-client";
import {
  CheckCheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CombineIcon,
  HistoryIcon,
  Redo2Icon,
  RotateCcwIcon,
  SaveIcon,
  ScissorsIcon,
  Trash2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useCommandRegistry } from "@/commands/commands-context";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { setHand, setVelocity, sharedValue } from "./edits";
import type { EditorState, NoteEditor } from "./note-editor";

/**
 * The note editor's tools over the piano roll: undo and redo, the hand and velocity of the
 * selection, splitting, merging, confirming and deleting notes, the doubtful notes one by
 * one, earlier revisions, and saving. Each button runs the command of the same name.
 */
export function NoteEditorBar({
  editor,
  revisions,
  saving,
  onRestore,
}: {
  editor: NoteEditor;
  /** The video's revisions, newest first, once loaded. */
  revisions: readonly NoteRevision[] | null;
  saving: boolean;
  /** Brings an earlier revision's notes into the editor. */
  onRestore: (revision: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const { notes, selection } = state;
  const hand = sharedValue(notes, selection, "hand");
  const date = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    [i18n.language],
  );

  return (
    <div
      className="flex min-h-9 shrink-0 flex-wrap items-center gap-x-1 gap-y-0.5 border-b bg-background px-2 py-1 text-xs"
      aria-label={t("notes.editor.title")}
      role="toolbar"
      data-testid="note-editor-bar"
    >
      <Status state={state} />
      <Divider />
      <CommandButton id="notes.undo" icon={<Undo2Icon />} />
      <CommandButton id="notes.redo" icon={<Redo2Icon />} />
      <Divider />
      {(["L", "R", null] as const).map((value) => (
        <Button
          key={value ?? "none"}
          variant="ghost"
          size="xs"
          disabled={selection.size === 0}
          aria-pressed={selection.size > 0 && hand === value}
          className={cn(selection.size > 0 && hand === value && "bg-muted")}
          title={t(value ? `notes.editor.hand.${value}` : "notes.editor.hand.none")}
          onClick={() => editor.apply(setHand(notes, selection, value as Hand | null))}
          data-testid={`note-hand-${value ?? "none"}`}
        >
          {t(value ? `notes.editor.handShort.${value}` : "notes.editor.handShort.none")}
        </Button>
      ))}
      <VelocityField editor={editor} state={state} />
      <Divider />
      <CommandButton id="notes.split" icon={<ScissorsIcon />} />
      <CommandButton id="notes.merge" icon={<CombineIcon />} />
      <CommandButton id="notes.confirm" icon={<CheckCheckIcon />} />
      <CommandButton id="notes.delete" icon={<Trash2Icon />} />
      <Divider />
      <CommandButton id="notes.previousDoubtful" icon={<ChevronLeftIcon />} />
      <span
        className={cn(
          "shrink-0 tabular-nums",
          state.doubtful > 0 ? "text-amber-400" : "text-muted-foreground",
        )}
        data-testid="note-doubtful"
      >
        {t("notes.editor.doubtful", { count: state.doubtful })}
      </span>
      <CommandButton id="notes.nextDoubtful" icon={<ChevronRightIcon />} />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-xs"
                title={t("notes.editor.revisions")}
                aria-label={t("notes.editor.revisions")}
                data-testid="note-revisions"
              >
                <HistoryIcon />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-auto">
            {(revisions ?? []).map((revision) => (
              <DropdownMenuItem
                key={revision.id}
                disabled={revision.number === state.parent && !state.dirty}
                onClick={() => onRestore(revision.number)}
                data-testid={`note-revision-${revision.number}`}
              >
                <span className="tabular-nums">#{revision.number}</span>
                <span>
                  {revision.author === "user"
                    ? t("notes.editor.byUser")
                    : t("notes.editor.byTranscription")}
                </span>
                <span className="text-muted-foreground">
                  {date.format(new Date(revision.created_at))}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <CommandButton id="notes.discard" icon={<RotateCcwIcon />} />
        <CommandButton
          id="notes.save"
          icon={<SaveIcon />}
          label={saving ? t("notes.editor.saving") : t("notes.editor.save")}
          variant="default"
          disabled={saving || !state.dirty}
        />
        <CommandButton id="notes.edit" icon={<XIcon />} title={t("notes.editor.close")} />
      </div>
    </div>
  );
}

function Status({ state }: { state: EditorState }) {
  const { t } = useTranslation();
  return (
    <span
      className="flex shrink-0 items-center gap-1 text-muted-foreground"
      data-testid="note-editor-status"
    >
      {state.parent !== null && <span>{t("notes.editor.revision", { number: state.parent })}</span>}
      {state.dirty && <span className="text-foreground">· {t("notes.editor.unsaved")}</span>}
      {state.newer !== null && (
        <span className="text-amber-400">· {t("notes.editor.newer", { number: state.newer })}</span>
      )}
      {state.selection.size > 0 && (
        <span>· {t("notes.editor.selected", { count: state.selection.size })}</span>
      )}
    </span>
  );
}

function Divider() {
  return <div className="mx-1 h-4 w-px shrink-0 bg-border" />;
}

/** A button that runs a command, with its title and shortcut as the tooltip. */
function CommandButton({
  id,
  icon,
  label,
  title,
  variant = "ghost",
  disabled = false,
}: {
  id: string;
  icon: ReactNode;
  label?: string;
  title?: string;
  variant?: "ghost" | "default";
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const command = registry.get(id);
  const enabled = command ? (command.enabled?.() ?? true) : false;
  const binding = registry.bindingsOf(id)[0];
  const name = title ?? (command ? t(command.title) : id);
  return (
    <Button
      variant={variant}
      size={label ? "xs" : "icon-xs"}
      disabled={disabled || !enabled}
      title={binding ? `${name} (${binding})` : name}
      aria-label={label ? undefined : name}
      onClick={(event) => {
        event.currentTarget.blur();
        registry.execute(id);
      }}
      data-testid={`note-command-${id.slice("notes.".length)}`}
    >
      {icon}
      {label}
    </Button>
  );
}

/** The selection's velocity: typed in, from 1 to 127, or left empty for unknown. */
function VelocityField({ editor, state }: { editor: NoteEditor; state: EditorState }) {
  const { t } = useTranslation();
  const { notes, selection } = state;
  const shared = sharedValue(notes, selection, "velocity");
  const shown = shared === undefined || shared === null ? "" : String(shared);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    if (text === shown) return;
    const value = text.trim() === "" ? null : Number(text);
    if (value !== null && !(value >= 1 && value <= 127)) {
      setText(shown);
      return;
    }
    editor.apply(setVelocity(notes, selection, value));
  };
  return (
    <input
      type="number"
      min={1}
      max={127}
      inputMode="numeric"
      disabled={selection.size === 0}
      value={text}
      placeholder={
        selection.size > 0 && shared === undefined
          ? t("notes.editor.mixed")
          : t("notes.editor.velocityShort")
      }
      title={t("notes.editor.velocityHelp")}
      aria-label={t("notes.editor.velocity")}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        // Enter and Escape belong to the field, not to the shortcuts.
        if (event.key === "Enter") {
          event.stopPropagation();
          commit();
          event.currentTarget.blur();
        } else if (event.key === "Escape") {
          event.stopPropagation();
          setText(shown);
          event.currentTarget.blur();
        }
      }}
      className="h-6 w-16 shrink-0 rounded-md border border-input bg-transparent px-1.5 text-xs tabular-nums outline-none focus-visible:border-ring disabled:opacity-50"
      data-testid="note-velocity"
    />
  );
}
