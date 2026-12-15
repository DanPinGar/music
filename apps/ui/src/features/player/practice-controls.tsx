import { DrumIcon, MoveHorizontalIcon, RepeatIcon, ScissorsIcon } from "lucide-react";
import { type MouseEvent, type ReactNode, type RefObject, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useCommandRegistry } from "@/commands/commands-context";
import { Shortcut } from "@/commands/shortcut";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { type BeatGrid, barBeat, tempoAt } from "./beat-grid";
import { parseGoTo } from "./go-to";
import { DEFAULT_TRAINER, type SpeedTrainer } from "./loop";
import {
  formatStep,
  formatTimecode,
  MAX_STEP_SECONDS,
  MIN_STEP_SECONDS,
  STEP_CHOICES,
} from "./navigation";
import type { PlayerRuntime } from "./player-runtime";
import { STEP_UNITS, setStepSeconds } from "./session";
import { playable, trimEnd, trimStart } from "./trim";
import { useClockOrigin } from "./use-clock-origin";

const CHIP =
  "h-7 gap-1.5 rounded-md px-2 font-mono text-xs tabular-nums text-muted-foreground hover:text-foreground";
const PRE_ROLLS = [0, 1, 2, 4] as const;
const SPEEDS = [0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1] as const;
const STEPS = [0.02, 0.05, 0.1] as const;

/** Runs a command from a button and gives the focus back to the player. */
function useRun() {
  const registry = useCommandRegistry();
  return (command: string) => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    registry.execute(command);
  };
}

function Choice<T extends number>({
  values,
  value,
  format,
  onChange,
  label,
}: {
  values: readonly T[];
  value: T;
  format: (value: T) => string;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <fieldset className="flex items-center justify-between gap-2">
      <legend className="sr-only">{label}</legend>
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="flex gap-0.5">
        {values.map((option) => (
          <Button
            key={option}
            size="xs"
            variant={option === value ? "secondary" : "ghost"}
            onClick={() => onChange(option)}
            aria-pressed={option === value}
          >
            {format(option)}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

function CommandRow({
  command,
  binding,
  onlyEnabled = false,
  children,
}: {
  command: string;
  binding?: string;
  /** Left out while the command cannot run (read when the popover opens). */
  onlyEnabled?: boolean;
  children: ReactNode;
}) {
  const run = useRun();
  const registry = useCommandRegistry();
  const found = registry.get(command);
  if (onlyEnabled && !(found && (found.enabled?.() ?? true))) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="h-auto min-h-7 w-full justify-between py-1 text-left whitespace-normal"
      onClick={run(command)}
    >
      {children}
      {binding && <Shortcut binding={binding} />}
    </Button>
  );
}

/** Bar and beat of the playhead and the tempo there, from the tapped beat grid. */
export function GridControl({
  runtime,
  videoRef,
  visible = true,
}: {
  runtime: PlayerRuntime;
  videoRef: RefObject<HTMLVideoElement | null>;
  visible?: boolean;
}) {
  const { t } = useTranslation();
  const grid = useStore(runtime.session, (state) => state.grid);
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" className={CHIP} data-testid="grid-position" />}
      >
        <DrumIcon />
        {grid ? <GridSummary grid={grid} videoRef={videoRef} visible={visible} /> : t("grid.none")}
      </PopoverTrigger>
      <PopoverContent className="w-80" align="start" side="top" finalFocus={false}>
        <PopoverTitle>{t("grid.title")}</PopoverTitle>
        <p className="text-xs text-muted-foreground">{t("grid.help")}</p>
        <CommandRow command="grid.tap" binding="T">
          {t("commands.tapTempo")}
        </CommandRow>
        <CommandRow command="analysis.detect" onlyEnabled>
          {t("commands.detectBeats")}
        </CommandRow>
        <CommandRow command="grid.applyDetected" onlyEnabled>
          {t("commands.applyDetectedGrid")}
        </CommandRow>
        {grid && (
          <>
            <Choice
              label={t("grid.beatsPerBar")}
              values={[2, 3, 4, 5, 6, 7] as const}
              value={grid.beatsPerBar as 2 | 3 | 4 | 5 | 6 | 7}
              format={String}
              onChange={(beatsPerBar) =>
                runtime.session.setState({ grid: { ...grid, beatsPerBar } })
              }
            />
            <CommandRow command="grid.downbeatHere">{t("commands.downbeatHere")}</CommandRow>
            <CommandRow command="grid.clear">{t("commands.clearGrid")}</CommandRow>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

function readGridPosition(grid: BeatGrid, time: number) {
  const { bar, beat } = barBeat(grid, time);
  return { bar, beat, bpm: Math.round(tempoAt(grid, time)) };
}

function GridSummary({
  grid,
  videoRef,
  visible,
}: {
  grid: BeatGrid;
  videoRef: RefObject<HTMLVideoElement | null>;
  visible: boolean;
}) {
  const { t } = useTranslation();
  const [pos, setPos] = useState(() => readGridPosition(grid, videoRef.current?.currentTime ?? 0));

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !visible) return;
    let frame = 0;
    const sync = () => {
      const next = readGridPosition(grid, video.currentTime);
      setPos((prev) =>
        prev.bar === next.bar && prev.beat === next.beat && prev.bpm === next.bpm ? prev : next,
      );
    };
    const tick = () => {
      frame = 0;
      sync();
      if (!video.paused && !video.ended) frame = requestAnimationFrame(tick);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    const events = ["play", "playing", "pause", "seeking", "seeked", "loadedmetadata", "ended"];
    for (const type of events) video.addEventListener(type, schedule);
    sync();
    if (!video.paused && !video.ended) schedule();
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      for (const type of events) video.removeEventListener(type, schedule);
    };
  }, [grid, videoRef, visible]);

  return <>{`${t("grid.position", { bar: pos.bar, beat: pos.beat })} · ♩${pos.bpm}`}</>;
}

/** What the arrow keys step by: seconds (how many), beats or bars. */
export function StepControl({ runtime }: { runtime: PlayerRuntime }) {
  const { t, i18n } = useTranslation();
  const stepUnit = useStore(runtime.session, (state) => state.stepUnit);
  const stepSeconds = useStore(runtime.session, (state) => state.stepSeconds);
  const hasGrid = useStore(runtime.session, (state) => state.grid !== null);
  const unit = hasGrid ? stepUnit : "seconds";
  const summary =
    unit === "seconds" ? formatStep(stepSeconds, i18n.language) : t(`player.stepUnits.${unit}`);

  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" className={CHIP} data-testid="step-unit" />}>
        <MoveHorizontalIcon />
        {t("player.step", { unit: summary })}
      </PopoverTrigger>
      <PopoverContent className="w-80" align="start" side="top" finalFocus={false}>
        <PopoverTitle>{t("step.title")}</PopoverTitle>
        <p className="text-xs text-muted-foreground">{t("step.help")}</p>
        <fieldset className="flex items-center justify-between gap-2">
          <legend className="sr-only">{t("step.unit")}</legend>
          <span className="text-xs text-muted-foreground">{t("step.unit")}</span>
          <div className="flex gap-0.5">
            {STEP_UNITS.map((option) => (
              <Button
                key={option}
                size="xs"
                variant={option === unit ? "secondary" : "ghost"}
                aria-pressed={option === unit}
                disabled={option !== "seconds" && !hasGrid}
                title={option !== "seconds" && !hasGrid ? t("step.needsGrid") : undefined}
                onClick={() => runtime.session.setState({ stepUnit: option })}
              >
                {t(`player.stepUnits.${option}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <fieldset className="flex flex-col gap-1.5">
          <legend className="sr-only">{t("step.seconds")}</legend>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{t("step.seconds")}</span>
            <div className="flex gap-0.5">
              {STEP_CHOICES.map((choice) => {
                const chosen = unit === "seconds" && Math.abs(choice - stepSeconds) < 1e-9;
                return (
                  <Button
                    key={choice}
                    size="xs"
                    variant={chosen ? "secondary" : "ghost"}
                    aria-pressed={chosen}
                    onClick={() => setStepSeconds(runtime.session, choice)}
                    data-testid={`step-${choice}`}
                  >
                    {choice.toLocaleString(i18n.language)}
                  </Button>
                );
              })}
            </div>
          </div>
          <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            {t("step.other")}
            <input
              key={stepSeconds}
              type="number"
              min={MIN_STEP_SECONDS}
              max={MAX_STEP_SECONDS}
              step={0.1}
              defaultValue={stepSeconds}
              className="h-7 w-20 rounded-md border bg-transparent px-2 text-right font-mono text-xs text-foreground"
              data-testid="step-seconds"
              onKeyDown={(event) => {
                // Shortcuts are off while typing here; Enter applies the value.
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              onBlur={(event) => {
                const value = Number.parseFloat(event.currentTarget.value);
                if (Number.isFinite(value) && value > 0) setStepSeconds(runtime.session, value);
              }}
            />
          </label>
        </fieldset>
        <div className="grid grid-cols-2 gap-1">
          <CommandRow command="player.shorterStep" binding="ArrowDown">
            {t("step.shorter")}
          </CommandRow>
          <CommandRow command="player.longerStep" binding="ArrowUp">
            {t("step.longer")}
          </CommandRow>
        </div>
        <CommandRow command="player.cycleStepUnit" binding="S">
          {t("commands.cycleStepUnit")}
        </CommandRow>
      </PopoverContent>
    </Popover>
  );
}

/** The loop and how it is practised: A-B, pre-roll, count-in and speed trainer. */
export function LoopControl({ runtime }: { runtime: PlayerRuntime }) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const loop = useStore(runtime.session, (state) => state.loop);
  const practice = useStore(runtime.session, (state) => state.practice);
  const repetitions = useStore(runtime.session, (state) => state.repetitions);
  const countingIn = useStore(runtime.session, (state) => state.countingIn);
  const origin = useClockOrigin(runtime.session);
  const setPractice = (changes: Partial<typeof practice>) =>
    runtime.session.setState({ practice: { ...practice, ...changes } });
  const setTrainer = (changes: Partial<SpeedTrainer>) => {
    const trainer = { ...(practice.trainer ?? DEFAULT_TRAINER), ...changes };
    if (trainer.to < trainer.from) trainer.to = trainer.from;
    setPractice({ trainer });
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className={cn(CHIP, loop?.enabled && "bg-sky-500/15 text-sky-300")}
            data-testid="loop-state"
          />
        }
      >
        <RepeatIcon />
        {countingIn
          ? t("loop.countingIn")
          : loop
            ? `${formatTimecode(loop.start - origin, true)}–${formatTimecode(loop.end - origin, true)}${loop.enabled ? ` ×${repetitions + 1}` : ""}`
            : t("loop.none")}
      </PopoverTrigger>
      <PopoverContent className="w-[28rem]" align="start" side="top" finalFocus={false}>
        <PopoverTitle>{t("loop.title")}</PopoverTitle>
        <p className="text-xs text-muted-foreground">{t("loop.help")}</p>
        <div className="grid grid-cols-2 gap-1">
          <CommandRow command="loop.setStart" binding="A">
            {t("commands.loopStart")}
          </CommandRow>
          <CommandRow command="loop.setEnd" binding="B">
            {t("commands.loopEnd")}
          </CommandRow>
          <CommandRow command="loop.toggle" binding="R">
            {loop?.enabled ? t("loop.turnOff") : t("loop.turnOn")}
          </CommandRow>
          <CommandRow command="loop.clear" binding="Shift+R">
            {t("commands.clearLoop")}
          </CommandRow>
          <CommandRow command="loop.save">{t("commands.saveLoop")}</CommandRow>
          <CommandRow command="loop.toSection">{t("commands.loopToSection")}</CommandRow>
        </div>
        <Choice
          label={t("loop.preRoll")}
          values={PRE_ROLLS}
          value={
            (PRE_ROLLS.find((beats) => beats === practice.preRollBeats) ??
              0) as (typeof PRE_ROLLS)[number]
          }
          format={(beats) => (beats === 0 ? t("loop.off") : t("loop.beats", { count: beats }))}
          onChange={(preRollBeats) => setPractice({ preRollBeats })}
        />
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {t("loop.countIn")}
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={practice.countIn}
            onChange={(event) => setPractice({ countIn: event.currentTarget.checked })}
          />
        </label>
        <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          {t("loop.trainer")}
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={practice.trainer !== null}
            data-testid="trainer-toggle"
            onChange={() => registry.execute("loop.toggleTrainer")}
          />
        </label>
        {practice.trainer && (
          <div className="flex flex-col gap-1.5 rounded-md bg-muted/40 p-2">
            <Choice
              label={t("loop.trainerFrom")}
              values={SPEEDS}
              value={closest(SPEEDS, practice.trainer.from)}
              format={percent}
              onChange={(from) => setTrainer({ from })}
            />
            <Choice
              label={t("loop.trainerStep")}
              values={STEPS}
              value={closest(STEPS, practice.trainer.step)}
              format={(step) => `+${Math.round(step * 100)}`}
              onChange={(step) => setTrainer({ step })}
            />
            <Choice
              label={t("loop.trainerTo")}
              values={SPEEDS}
              value={closest(SPEEDS, practice.trainer.to)}
              format={percent}
              onChange={(to) => setTrainer({ to })}
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The trim: the stretch of the video kept, its edges typed or set at the playhead. */
export function TrimControl({ runtime, duration }: { runtime: PlayerRuntime; duration: number }) {
  const { t } = useTranslation();
  const trim = useStore(runtime.session, (state) => state.trim);
  const bounds = playable(trim, duration);
  const set = (change: typeof trimStart) => (time: number) =>
    runtime.session.setState({ trim: change(trim, time, duration) });

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className={cn(CHIP, trim && "bg-amber-500/15 text-amber-300")}
            data-testid="trim-state"
          />
        }
      >
        <ScissorsIcon />
        {/* The trim's edges in the original video (the clock counts from its start). */}
        {trim
          ? `${formatTimecode(bounds.start, true)}–${formatTimecode(bounds.end, true)}`
          : t("trim.none")}
      </PopoverTrigger>
      <PopoverContent className="w-80" align="start" side="top" finalFocus={false}>
        <PopoverTitle>{t("trim.title")}</PopoverTitle>
        <p className="text-xs text-muted-foreground">{t("trim.help")}</p>
        <TimeField
          label={t("trim.start")}
          value={bounds.start}
          onChange={set(trimStart)}
          testId="trim-start"
        />
        <TimeField
          label={t("trim.end")}
          value={bounds.end}
          onChange={set(trimEnd)}
          testId="trim-end"
        />
        <div className="grid grid-cols-2 gap-1">
          <CommandRow command="trim.start" binding="Shift+Home">
            {t("trim.startHere")}
          </CommandRow>
          <CommandRow command="trim.end" binding="Shift+End">
            {t("trim.endHere")}
          </CommandRow>
        </div>
        <CommandRow command="trim.clear" onlyEnabled>
          {t("commands.clearTrim")}
        </CommandRow>
      </PopoverContent>
    </Popover>
  );
}

/** A time typed as "1:23.5" (or "83.5"), applied on Enter or when leaving the field. */
function TimeField({
  label,
  value,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  onChange: (time: number) => void;
  testId: string;
}) {
  const { t } = useTranslation();
  const shown = Number.isFinite(value) ? formatTimecode(value, true) : "";
  return (
    <label className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
      {label}
      <input
        key={shown}
        type="text"
        inputMode="decimal"
        defaultValue={shown}
        title={t("trim.invalid")}
        className="h-7 w-28 rounded-md border bg-transparent px-2 text-right font-mono text-xs text-foreground"
        data-testid={testId}
        onKeyDown={(event) => {
          // Shortcuts are off while typing here; Enter applies the value.
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        onBlur={(event) => {
          // Left as shown (rounded to a tenth), the value stays exactly as it was.
          if (event.currentTarget.value === shown) return;
          const target = parseGoTo(event.currentTarget.value);
          if (target?.kind === "time") onChange(target.time);
          else event.currentTarget.value = shown;
        }}
      />
    </label>
  );
}

function percent(speed: number): string {
  return `${Math.round(speed * 100)}%`;
}

function closest<T extends number>(values: readonly T[], value: number): T {
  return values.reduce((best, option) =>
    Math.abs(option - value) < Math.abs(best - value) ? option : best,
  );
}
