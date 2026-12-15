import { KeyboardIcon, PianoIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useStore } from "zustand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { useCommandList, useCommandRegistry } from "./commands-context";
import { groupCommands } from "./group-commands";
import { bindingFromEvent, macFallbackBinding } from "./keymap";
import {
  learnMidi,
  type MidiState,
  type MidiTrigger,
  midiController,
  midiLabel,
  midiStore,
  triggersOf,
  unbindMidi,
} from "./midi";
import type { Command } from "./registry";
import { Shortcut } from "./shortcut";

/** Pedals with a name of their own. */
const PEDALS = new Set([64, 66, 67]);

/**
 * "?": every command with its keyboard shortcuts (customisable in place) and the MIDI keys,
 * pedals or buttons bound to it ("MIDI" waits for a MIDI event).
 */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const commands = useCommandList();
  const midi = useStore(midiStore);
  const [capturingKeyFor, setCapturingKeyFor] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !capturingKeyFor) return;
    function onKeyDown(event: KeyboardEvent) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setCapturingKeyFor(null);
        return;
      }
      const rawBinding = bindingFromEvent(event);
      if (!rawBinding || !capturingKeyFor) return;
      // On macOS, normalize Command (Meta+) to canonical Ctrl+ so it displaces default bindings.
      const binding = macFallbackBinding(rawBinding) ?? rawBinding;
      const command = registry.get(capturingKeyFor);
      const { displaced } = registry.setBinding(capturingKeyFor, binding);
      setCapturingKeyFor(null);
      if (command) {
        const displacedCommand = displaced ? registry.get(displaced) : undefined;
        toast.success(
          displacedCommand
            ? t("shortcuts.keyBoundDisplaced", {
                binding,
                command: t(command.title),
                displaced: t(displacedCommand.title),
              })
            : t("shortcuts.keyBound", { binding, command: t(command.title) }),
        );
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, capturingKeyFor, registry, t]);

  useEffect(() => {
    if (!open) return;
    return midiStore.subscribe((state, previous) => {
      const learnedFor = previous.learning;
      if (!learnedFor || state.learning !== null) return;
      const learned = Object.entries(state.bindings).find(
        ([trigger, bound]) => bound === learnedFor && previous.bindings[trigger] !== bound,
      );
      if (!learned) return;
      const command = registry.get(learnedFor);
      if (!command) return;
      const controller = midiController(learned[0]);
      const binding =
        controller !== null && PEDALS.has(controller)
          ? t(`shortcuts.pedals.${controller as 64 | 66 | 67}`)
          : midiLabel(learned[0]);
      toast.success(t("shortcuts.midiBound", { binding, command: t(command.title) }));
    });
  }, [open, registry, t]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          learnMidi(midiStore, null);
          setCapturingKeyFor(null);
        }
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle>{t("shortcuts.title")}</DialogTitle>
            {registry.hasCustomBindings() && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => {
                  registry.resetAllBindings();
                  toast(t("shortcuts.resetAllDone"));
                }}
                data-testid="shortcuts-reset-all"
              >
                <RotateCcwIcon className="size-3" />
                {t("shortcuts.resetAll")}
              </Button>
            )}
          </div>
          <DialogDescription>{t("shortcuts.description")}</DialogDescription>
        </DialogHeader>
        <MidiStatus midi={midi} />
        <div className="flex max-h-[60vh] flex-col gap-5 overflow-y-auto pr-1">
          {groupCommands(commands).map(([group, items]) => (
            <section key={group}>
              <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                {t(`commandGroups.${group}`)}
              </h3>
              <ul className="flex flex-col gap-1.5">
                {items.map((command) => (
                  <CommandShortcuts
                    key={command.id}
                    command={command}
                    bindings={registry.bindingsOf(command.id)}
                    custom={registry.isCustom(command.id)}
                    capturingKey={capturingKeyFor === command.id}
                    onCaptureKey={() => {
                      learnMidi(midiStore, null);
                      setCapturingKeyFor((current) => (current === command.id ? null : command.id));
                    }}
                    onResetKey={() => registry.resetBinding(command.id)}
                    onLearnMidi={() => {
                      setCapturingKeyFor(null);
                      learnMidi(midiStore, midi.learning === command.id ? null : command.id);
                    }}
                    midi={midi}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The MIDI inputs heard, or why there are none. */
function MidiStatus({ midi }: { midi: MidiState }) {
  const { t } = useTranslation();
  const status =
    midi.access === "off"
      ? t("shortcuts.midiHelp")
      : midi.access === "connecting"
        ? t("shortcuts.midiConnecting")
        : midi.access === "lost"
          ? t("shortcuts.midiLost")
          : midi.inputs.length === 0
            ? t("shortcuts.midiNone")
            : t("shortcuts.midiInputs", { list: midi.inputs.join(", ") });
  return (
    <p
      className="flex items-center gap-2 text-xs text-muted-foreground"
      data-testid="midi-status"
      data-access={midi.access}
    >
      <PianoIcon className="size-3.5 shrink-0" />
      {status}
    </p>
  );
}

function CommandShortcuts({
  command,
  bindings,
  custom,
  capturingKey,
  onCaptureKey,
  onResetKey,
  onLearnMidi,
  midi,
}: {
  command: Command;
  bindings: readonly string[];
  custom: boolean;
  capturingKey: boolean;
  onCaptureKey: () => void;
  onResetKey: () => void;
  onLearnMidi: () => void;
  midi: MidiState;
}) {
  const { t } = useTranslation();
  const triggers = triggersOf(midi.bindings, command.id);
  const learning = midi.learning === command.id;
  const name = (trigger: MidiTrigger) => {
    const controller = midiController(trigger);
    return controller !== null && PEDALS.has(controller)
      ? t(`shortcuts.pedals.${controller as 64 | 66 | 67}`)
      : midiLabel(trigger);
  };
  return (
    <li className="group flex items-center justify-between gap-4" data-testid="shortcut-row">
      <span className="text-sm">{t(command.title)}</span>
      <span className="flex flex-wrap items-center justify-end gap-1.5">
        {bindings.map((binding) => (
          <Shortcut key={binding} binding={binding} />
        ))}
        {triggers.map((trigger) => (
          <Kbd
            key={trigger}
            className="pointer-events-auto gap-1 pr-0.5"
            data-testid="midi-binding"
          >
            {name(trigger)}
            <button
              type="button"
              className="rounded-sm opacity-60 hover:opacity-100"
              aria-label={t("shortcuts.midiRemove", { binding: name(trigger) })}
              title={t("shortcuts.midiRemove", { binding: name(trigger) })}
              onClick={() => unbindMidi(midiStore, trigger)}
            >
              <XIcon className="size-3" />
            </button>
          </Kbd>
        ))}
        {bindings.length === 0 && triggers.length === 0 && !learning && !capturingKey && (
          <span className="text-xs text-muted-foreground">{t("shortcuts.none")}</span>
        )}
        {custom && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="text-muted-foreground opacity-60 hover:opacity-100"
            aria-label={t("shortcuts.resetOne")}
            title={t("shortcuts.resetOne")}
            onClick={onResetKey}
            data-testid={`key-reset-${command.id}`}
          >
            <RotateCcwIcon className="size-3" />
          </Button>
        )}
        <Button
          variant={capturingKey ? "secondary" : "ghost"}
          size="xs"
          className={cn(
            "text-muted-foreground",
            capturingKey ? "animate-pulse text-foreground" : "opacity-50 group-hover:opacity-100",
          )}
          aria-pressed={capturingKey}
          title={capturingKey ? t("shortcuts.keyCancel") : t("shortcuts.keyLearnHelp")}
          onClick={onCaptureKey}
          data-testid={`key-learn-${command.id}`}
        >
          <KeyboardIcon className="size-3" />
          {capturingKey ? t("shortcuts.keyWaiting") : t("shortcuts.keyLearn")}
        </Button>
        <Button
          variant={learning ? "secondary" : "ghost"}
          size="xs"
          className={cn(
            "text-muted-foreground",
            learning ? "animate-pulse text-foreground" : "opacity-50 group-hover:opacity-100",
          )}
          aria-pressed={learning}
          title={learning ? t("shortcuts.midiCancel") : t("shortcuts.midiLearnHelp")}
          onClick={onLearnMidi}
          data-testid={`midi-learn-${command.id}`}
        >
          {learning ? t("shortcuts.midiWaiting") : t("shortcuts.midiLearn")}
        </Button>
      </span>
    </li>
  );
}
