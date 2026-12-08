import { PianoIcon, XIcon } from "lucide-react";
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
 * "?": every command with its shortcuts, grouped, and the MIDI keys, pedals or buttons bound to
 * it: "MIDI" next to a command waits for one to bind (MIDI learn).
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

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) learnMidi(midiStore, null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("shortcuts.title")}</DialogTitle>
          <DialogDescription>{t("shortcuts.description")}</DialogDescription>
        </DialogHeader>
        <MidiStatus midi={midi} />
        <div className="flex max-h-[60vh] flex-col gap-5 overflow-y-auto">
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
  midi,
}: {
  command: Command;
  bindings: readonly string[];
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
      <span>{t(command.title)}</span>
      <span className="flex flex-wrap items-center justify-end gap-2">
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
        {bindings.length === 0 && triggers.length === 0 && !learning && (
          <span className="text-xs text-muted-foreground">{t("shortcuts.none")}</span>
        )}
        <Button
          variant={learning ? "secondary" : "ghost"}
          size="xs"
          className={cn(
            "text-muted-foreground",
            learning ? "animate-pulse text-foreground" : "opacity-50 group-hover:opacity-100",
          )}
          aria-pressed={learning}
          title={learning ? t("shortcuts.midiCancel") : t("shortcuts.midiLearnHelp")}
          onClick={() => {
            if (learning) {
              learnMidi(midiStore, null);
              return;
            }
            learnMidi(midiStore, command.id);
            const stop = midiStore.subscribe((state, previous) => {
              if (state.learning === previous.learning) return;
              stop();
              const learned = Object.entries(state.bindings).find(
                ([trigger, bound]) => bound === command.id && previous.bindings[trigger] !== bound,
              );
              if (learned && state.learning === null) {
                toast.success(
                  t("shortcuts.midiBound", {
                    binding: name(learned[0]),
                    command: t(command.title),
                  }),
                );
              }
            });
          }}
          data-testid={`midi-learn-${command.id}`}
        >
          {learning ? t("shortcuts.midiWaiting") : t("shortcuts.midiLearn")}
        </Button>
      </span>
    </li>
  );
}
