import type {
  CadenceKind,
  HarmonicFunction,
  Harmony,
  HarmonyChord,
  HarmonySection,
  Video,
} from "@segno/api-client";
import { Link } from "@tanstack/react-router";
import { BookOpenIcon, CircleHelpIcon, PlayIcon } from "lucide-react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { termMarker } from "@/features/glossary/find-terms";
import { MarkedLink } from "@/features/glossary/glossary-link";
import { keyInfo, keyName } from "@/features/library/musical-keys";
import { notePlayer } from "@/features/music/note-player";
import { numeralTopic, REMARK_TOPICS, sectionOfTopic } from "@/features/theory/content";
import { remarkMarks } from "@/lib/remark-marks";
import { cn } from "@/lib/utils";
import { CadencePlay, ChordPlay, SectionPlay } from "./chord-play";
import { beatsPerBar, useIsChordLit } from "./chord-sound";
import {
  type Bar,
  barsOf,
  chordKey,
  chordSymbol,
  keyAt,
  LAYERS,
  type Layer,
  pitchName,
  type Remark,
  remarksOf,
} from "./notation";
import { proseMarker } from "./prose-chords";
import { RomanNumeral } from "./roman-numeral";

const LAYERS_KEY = "segno.harmony.layers";

function storedLayers(): Set<Layer> {
  try {
    const stored = localStorage.getItem(LAYERS_KEY);
    if (stored) {
      const names: unknown = JSON.parse(stored);
      if (Array.isArray(names)) {
        return new Set(LAYERS.filter((layer) => names.includes(layer)));
      }
    }
  } catch {
    // Unreadable: every layer shows.
  }
  return new Set(LAYERS);
}

function storeLayers(layers: ReadonlySet<Layer>): void {
  try {
    localStorage.setItem(LAYERS_KEY, JSON.stringify([...layers]));
  } catch {
    // Storage unavailable: the layers reset on the next visit.
  }
}

/** Colours of the three harmonic functions: tonic blue, subdominant green, dominant red. */
const FUNCTION_TEXT: Record<HarmonicFunction, string> = {
  tonic: "text-sky-300",
  subdominant: "text-emerald-300",
  dominant: "text-rose-300",
};
const FUNCTION_BAR: Record<HarmonicFunction, string> = {
  tonic: "bg-sky-400",
  subdominant: "bg-emerald-400",
  dominant: "bg-rose-400",
};
const CADENCE_STYLE: Record<CadenceKind, string> = {
  perfect_authentic: "bg-amber-400/20 text-amber-200",
  imperfect_authentic: "bg-amber-400/15 text-amber-200/90",
  half: "bg-orange-400/15 text-orange-200",
  plagal: "bg-lime-400/15 text-lime-200",
  deceptive: "bg-fuchsia-400/15 text-fuchsia-200",
  phrygian: "bg-orange-400/15 text-orange-200",
};

/**
 * Markdown written in the analysis. The glossary's words get a link to their entry, and chords
 * and progressions a button to hear them (numerals read in `musicKey`); links written in it are
 * shown but never followed.
 */
function Prose({
  text,
  musicKey,
  className,
}: {
  text: string;
  musicKey?: string | null;
  className?: string;
}) {
  const plugins = useMemo(
    () => [remarkGfm, remarkMarks(() => [termMarker(), proseMarker(musicKey)])],
    [musicKey],
  );
  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => (
        <MarkedLink
          href={href}
          musicKey={musicKey}
          other={() => (
            <span className="underline decoration-dotted" title={href}>
              {children}
            </span>
          )}
        >
          {children}
        </MarkedLink>
      ),
    }),
    [musicKey],
  );
  return (
    <div
      className={cn(
        "text-sm leading-relaxed break-words",
        "[&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_li+li]:mt-0.5",
        "[&_p+p]:mt-2 [&_p+ul]:mt-1 [&_strong]:font-semibold [&_em]:italic",
        "[&_table]:my-2 [&_th]:pr-6 [&_th]:pb-0.5 [&_th]:text-left [&_th]:font-semibold",
        "[&_td]:pr-6 [&_td]:py-0.5 [&_td]:align-top [&_thead]:border-b [&_thead]:border-border",
        className,
      )}
    >
      <Markdown remarkPlugins={plugins} components={components}>
        {text}
      </Markdown>
    </div>
  );
}

/** A key as the reader says it ("Mi♭ mayor"), or as written if it is not one. */
function useKeyName(): (key: string) => string {
  const { i18n } = useTranslation();
  return useCallback(
    (key: string) => {
      const info = keyInfo(key);
      return info ? keyName(info, i18n.language) : key;
    },
    [i18n.language],
  );
}

/**
 * A song's harmonic analysis: its summary, then each section bar by bar (chord symbols, Roman
 * numerals coloured by function, cadences, modulations, non-chord tones, voice leading) with the
 * remarks on them underneath, and the sources it follows.
 */
export function HarmonyView({
  video,
  harmony,
  focus = null,
  onOpenScore,
}: {
  video: Video;
  harmony: Harmony;
  /** A bar of a section to select and bring into view (a link from the Theory tab). */
  focus?: { section: number; bar: number } | null;
  /** Opens the song's score at a page, when it has one. */
  onOpenScore?: (page: number) => void;
}) {
  const { t } = useTranslation();
  const [layers, setLayers] = useState(storedLayers);
  const [selected, setSelected] = useState<{ section: number; bar: number } | null>(focus);
  const perBar = beatsPerBar(harmony.time_signature);
  // The summary's numerals are read in the key the music starts in.
  const first = harmony.sections[0];
  const opening = first ? keyAt(first, first.first_bar) : null;
  const focusSection = focus?.section;
  const focusBar = focus?.bar;
  useEffect(() => {
    if (focusSection === undefined || focusBar === undefined) return;
    setSelected({ section: focusSection, bar: focusBar });
    document
      .querySelector(
        `[data-testid=harmony-section][data-section-index="${focusSection}"] [data-testid=harmony-bar][data-bar="${focusBar}"]`,
      )
      ?.scrollIntoView({ block: "center" });
  }, [focusSection, focusBar]);
  // Stop any playing chord, cadence, section or prose progression on song change or unmount.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs per song on purpose
  useEffect(() => () => notePlayer.stop(), [video.id]);

  const toggle = (layer: Layer) => {
    const next = new Set(layers);
    if (next.has(layer)) next.delete(layer);
    else next.add(layer);
    setLayers(next);
    storeLayers(next);
  };

  return (
    <article className="flex flex-col gap-6" data-testid="harmony-view">
      <Prose text={harmony.summary} musicKey={opening} className="max-w-3xl" />

      <div className="sticky top-0 z-10 -mx-1 flex flex-wrap items-center gap-1.5 rounded-lg bg-background/90 px-2 py-2 backdrop-blur-md">
        <span className="mr-1 text-xs font-medium text-muted-foreground">
          {t("harmony.layers")}
        </span>
        {LAYERS.map((layer) => (
          <button
            key={layer}
            type="button"
            aria-pressed={layers.has(layer)}
            onClick={() => toggle(layer)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all hover:bg-accent/70",
              layers.has(layer)
                ? "border-primary/50 bg-primary/14 text-primary"
                : "border-border/80 bg-card/50 text-muted-foreground hover:text-foreground",
            )}
            data-testid="harmony-layer"
            data-layer={layer}
          >
            {t(`harmony.layer.${layer}`)}
          </button>
        ))}
        <TheoryLink topic="reading.layers" label={t("theory.readHelp")} testId="harmony-help">
          <CircleHelpIcon className="size-3.5" />
        </TheoryLink>
        {layers.has("functions") && (
          <span className="ml-auto flex gap-2 text-xs text-muted-foreground">
            {(["tonic", "subdominant", "dominant"] as const).map((fn) => (
              <span key={fn} className="flex items-center gap-1">
                <span className={cn("size-2 rounded-full", FUNCTION_BAR[fn])} />
                {t(`harmony.function.${fn}`)}
              </span>
            ))}
          </span>
        )}
      </div>

      {harmony.sections.map((section, index) => (
        <SectionView
          // Sections never reorder while shown.
          // biome-ignore lint/suspicious/noArrayIndexKey: two sections may share a name
          key={index}
          index={index}
          videoId={video.id}
          playId={`${video.id}:${index}`}
          section={section}
          beatsPerBar={perBar}
          layers={layers}
          selectedBar={selected?.section === index ? selected.bar : null}
          onSelectBar={(bar) =>
            setSelected((current) =>
              bar === null || (current?.section === index && current.bar === bar)
                ? null
                : { section: index, bar },
            )
          }
          onOpenScore={video.has_sheet_music ? onOpenScore : undefined}
        />
      ))}

      {harmony.sources.length > 0 && (
        <footer className="flex flex-col gap-1.5 border-t pt-4" data-testid="harmony-sources">
          <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <BookOpenIcon className="size-3.5" />
            {t("harmony.sources")}
          </h3>
          <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
            {harmony.sources.map((source) => (
              <li key={`${source.title}${source.url ?? ""}`}>
                <span className="text-foreground/80">{source.title}</span>
                {source.url && (
                  <>
                    {" · "}
                    <span className="select-all break-all" title={source.url}>
                      {source.url}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </footer>
      )}
    </article>
  );
}

function SectionView({
  index,
  videoId,
  playId,
  section,
  beatsPerBar,
  layers,
  selectedBar,
  onSelectBar,
  onOpenScore,
}: {
  index: number;
  videoId: string;
  /** Names what this section plays for the note player: the song and the section. */
  playId: string;
  section: HarmonySection;
  beatsPerBar: number;
  layers: ReadonlySet<Layer>;
  selectedBar: number | null;
  onSelectBar: (bar: number | null) => void;
  onOpenScore?: (page: number) => void;
}) {
  const { t } = useTranslation();
  const keyNameOf = useKeyName();
  const remarks = useMemo(() => remarksOf(section, layers), [section, layers]);
  const bars = useMemo(() => barsOf(section), [section]);
  const page = section.page;
  return (
    <section
      className="studio-card flex flex-col gap-3.5 rounded-xl p-4 ring-1 ring-border"
      data-testid="harmony-section"
      data-section-index={index}
      data-first-bar={section.first_bar}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border/60 pb-2.5">
        <h3 className="font-heading text-base font-semibold tracking-tight">{section.label}</h3>
        <span className="text-sm text-muted-foreground tabular-nums">
          {section.first_bar === section.last_bar
            ? t("harmony.bar", { bar: section.first_bar })
            : t("harmony.bars", { first: section.first_bar, last: section.last_bar })}
        </span>
        <span className="text-sm">{keyNameOf(section.key)}</span>
        {page != null && onOpenScore && (
          <button
            type="button"
            className="text-xs text-muted-foreground underline decoration-dotted hover:text-foreground"
            title={t("harmony.pageHint")}
            onClick={() => onOpenScore(page)}
            data-testid="harmony-page-link"
          >
            {t("harmony.page", { page })}
          </button>
        )}
        <SectionPlay id={`section:${playId}`} section={section} beatsPerBar={beatsPerBar} />
        <Link
          to="/videos/$videoId"
          params={{ videoId }}
          search={{ bar: selectedBar ?? section.first_bar }}
          className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title={t("harmony.openBarInPlayer", { bar: selectedBar ?? section.first_bar })}
          data-testid="harmony-open-bar-player"
        >
          <PlayIcon className="size-3" />
          {t("harmony.barShort", { bar: selectedBar ?? section.first_bar })}
        </Link>
      </div>
      {section.summary && (
        <Prose
          text={section.summary}
          musicKey={keyAt(section, section.first_bar)}
          className="text-muted-foreground"
        />
      )}

      <div className="flex flex-wrap gap-1.5">
        {bars.map((bar) => (
          <BarView
            key={bar.bar}
            playId={playId}
            bar={bar}
            section={section}
            layers={layers}
            selected={selectedBar === bar.bar}
            onSelect={() => onSelectBar(bar.bar)}
          />
        ))}
      </div>

      {remarks.length > 0 && (
        <ul className="flex flex-col gap-1.5 border-t pt-3">
          {remarks.map((remark) => (
            <RemarkView
              key={remarkKey(remark)}
              playId={playId}
              remark={remark}
              section={section}
              beatsPerBar={beatsPerBar}
              selected={selectedBar === remark.bar}
              onSelect={() => onSelectBar(remark.bar)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function remarkKey(remark: Remark): string {
  const what =
    remark.layer === "chords"
      ? remark.chord.symbol
      : remark.layer === "cadences"
        ? remark.cadence.kind
        : remark.layer === "modulations"
          ? remark.modulation.to
          : remark.layer === "tones"
            ? `${remark.tone.kind}${remark.tone.pitch ?? ""}${remark.tone.voice ?? ""}`
            : `${remark.remark.kind}${remark.remark.note.slice(0, 40)}`;
  return `${remark.layer}:${remark.bar}:${remark.beat}:${what}`;
}

function BarView({
  playId,
  bar,
  section,
  layers,
  selected,
  onSelect,
}: {
  playId: string;
  bar: Bar;
  section: HarmonySection;
  layers: ReadonlySet<Layer>;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const keyNameOf = useKeyName();
  const badges = (
    <>
      {layers.has("modulations") &&
        bar.modulations.map((modulation) => (
          <span
            key={`m${modulation.to}${modulation.beat ?? 1}`}
            className="rounded bg-violet-400/15 px-1 text-[10px] text-violet-200"
            title={t("harmony.modulationTo", { key: keyNameOf(modulation.to) })}
          >
            → {keyNameOf(modulation.to)}
          </span>
        ))}
      {layers.has("cadences") &&
        bar.cadences.map((cadence) => (
          <span
            key={`c${cadence.kind}${cadence.beat ?? 1}`}
            className={cn("rounded px-1 text-[10px]", CADENCE_STYLE[cadence.kind])}
            title={t(`harmony.cadence.${cadence.kind}`)}
          >
            {t(`harmony.cadenceShort.${cadence.kind}`)}
          </span>
        ))}
      {layers.has("tones") && bar.tones.length > 0 && (
        <span
          className="rounded bg-muted px-1 text-[10px] text-muted-foreground"
          title={t("harmony.tonesInBar", { count: bar.tones.length })}
        >
          ♪ {bar.tones.length}
        </span>
      )}
      {layers.has("voiceLeading") && bar.voiceLeading.length > 0 && (
        <span
          className="rounded bg-muted px-1 text-[10px] text-muted-foreground"
          title={t("harmony.voiceLeadingInBar", { count: bar.voiceLeading.length })}
        >
          ⇅ {bar.voiceLeading.length}
        </span>
      )}
    </>
  );
  // The whole cell selects the bar; the chords' buttons to hear them sit above it, shown while
  // the pointer is over the bar or the bar is selected.
  return (
    <div
      className={cn(
        "group/bar relative flex min-h-16 min-w-14 flex-col items-start gap-1 rounded-lg border border-border/80 bg-background/45 px-2.5 py-1.5 transition-all hover:border-foreground/20 hover:bg-accent/45",
        selected && "border-primary/70 bg-primary/8 ring-2 ring-primary/35",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={t("harmony.bar", { bar: bar.bar })}
        className="absolute inset-0 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        data-testid="harmony-bar"
        data-bar={bar.bar}
      />
      <span className="text-[10px] text-muted-foreground tabular-nums">{bar.bar}</span>
      <span className="flex items-end gap-2.5">
        {bar.chords.map((chord) => (
          <ChordView
            key={`${chord.bar}:${chord.beat}`}
            playId={chordPlayId(playId, chord)}
            chord={chord}
            section={section}
            layers={layers}
            showPlay={selected}
          />
        ))}
      </span>
      <span className="flex flex-wrap gap-1">{badges}</span>
    </div>
  );
}

/** What the note player calls a chord of a section, the same in its bar and in its remark. */
function chordPlayId(playId: string, chord: HarmonyChord): string {
  return `chord:${playId}:${chord.bar}:${chord.beat ?? 1}`;
}

function ChordView({
  playId,
  chord,
  section,
  layers,
  showPlay,
}: {
  playId: string;
  chord: HarmonyChord;
  section: HarmonySection;
  layers: ReadonlySet<Layer>;
  /** Show the button to hear it even without the pointer over the bar. */
  showPlay: boolean;
}) {
  const { t } = useTranslation();
  const keyNameOf = useKeyName();
  const sounding = useIsChordLit(chord);
  const fn = layers.has("functions") ? chord.function : null;
  const title = [
    chordSymbol(chord.symbol),
    chord.numeral ? `${chord.numeral} · ${keyNameOf(chordKey(section, chord))}` : null,
    chord.function ? t(`harmony.function.${chord.function}`) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <span
      className={cn(
        "flex flex-col items-start gap-0.5 rounded-sm transition-colors",
        sounding && "bg-primary/20 ring-4 ring-primary/20",
      )}
      title={title}
      data-testid="harmony-chord"
      data-symbol={chord.symbol}
      data-numeral={chord.numeral ?? undefined}
      data-sounding={sounding || undefined}
    >
      <span className="flex items-center gap-0.5">
        {layers.has("chords") && (
          <span className="text-sm font-medium whitespace-nowrap">{chordSymbol(chord.symbol)}</span>
        )}
        <ChordPlay
          id={playId}
          section={section}
          chord={chord}
          className="relative z-10"
          onHoverOnly={!showPlay}
        />
      </span>
      {layers.has("numerals") && chord.numeral && (
        <RomanNumeral numeral={chord.numeral} className={cn("text-sm", fn && FUNCTION_TEXT[fn])} />
      )}
      {fn && <span className={cn("h-0.5 w-full rounded-full", FUNCTION_BAR[fn])} />}
    </span>
  );
}

function RemarkView({
  playId,
  remark,
  section,
  beatsPerBar,
  selected,
  onSelect,
}: {
  playId: string;
  remark: Remark;
  section: HarmonySection;
  beatsPerBar: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t, i18n } = useTranslation();
  const keyNameOf = useKeyName();
  const place =
    remark.beat !== 1
      ? t("harmony.barBeat", { bar: remark.bar, beat: remark.beat.toLocaleString(i18n.language) })
      : t("harmony.bar", { bar: remark.bar });
  let heading: ReactNode;
  let play: ReactNode = null;
  let note: string | null | undefined;
  let topic: string | undefined;
  // Numerals in the note are read in the key in force where it is.
  let musicKey = keyAt(section, remark.bar, remark.beat);
  switch (remark.layer) {
    case "chords": {
      const { chord } = remark;
      heading = (
        <span className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="font-medium">{chordSymbol(chord.symbol)}</span>
          {chord.numeral && (
            <>
              <RomanNumeral
                numeral={chord.numeral}
                className={chord.function ? FUNCTION_TEXT[chord.function] : undefined}
              />
              <span className="text-xs text-muted-foreground">
                {t("harmony.inKey", { key: keyNameOf(chordKey(section, chord)) })}
              </span>
            </>
          )}
        </span>
      );
      play = (
        <ChordPlay
          id={chordPlayId(playId, chord)}
          section={section}
          chord={chord}
          className="mt-0.5"
        />
      );
      note = chord.note;
      topic = numeralTopic(chord.numeral);
      musicKey = chordKey(section, chord);
      break;
    }
    case "cadences":
      heading = (
        <span className={cn("w-fit rounded px-1", CADENCE_STYLE[remark.cadence.kind])}>
          {t(`harmony.cadence.${remark.cadence.kind}`)}
        </span>
      );
      play = (
        <CadencePlay
          id={`cadence:${playId}:${remark.bar}:${remark.beat}:${remark.cadence.kind}`}
          section={section}
          cadence={remark.cadence}
          beatsPerBar={beatsPerBar}
        />
      );
      note = remark.cadence.note;
      topic = REMARK_TOPICS.cadence[remark.cadence.kind];
      break;
    case "modulations": {
      const { modulation } = remark;
      heading = (
        <span>
          <span className="text-violet-200">
            {t("harmony.modulationTo", { key: keyNameOf(modulation.to) })}
          </span>
          <span className="text-muted-foreground">
            {", "}
            {t(`harmony.modulation.${modulation.kind}`)}
            {modulation.pivot && ` (${modulation.pivot})`}
          </span>
        </span>
      );
      note = modulation.note;
      topic = REMARK_TOPICS.modulation[modulation.kind];
      break;
    }
    case "tones": {
      const { tone } = remark;
      heading = (
        <span>
          {t(`harmony.tone.${tone.kind}`)}
          <span className="text-muted-foreground">
            {tone.pitch && ` · ${pitchName(tone.pitch, i18n.language)}`}
            {tone.voice && ` · ${tone.voice}`}
          </span>
        </span>
      );
      note = tone.note;
      topic = REMARK_TOPICS.tone[tone.kind];
      break;
    }
    case "voiceLeading":
      heading = <span>{t(`harmony.voice.${remark.remark.kind}`)}</span>;
      note = remark.remark.note;
      topic = REMARK_TOPICS.voice[remark.remark.kind];
      break;
  }
  return (
    <li
      className={cn(
        "grid grid-cols-[5.5rem_1fr] gap-x-3 rounded-md px-1.5 py-1 text-sm",
        selected && "bg-primary/10",
      )}
      data-testid="harmony-remark"
      data-layer={remark.layer}
      data-bar={remark.bar}
    >
      <button
        type="button"
        onClick={onSelect}
        className="self-start text-left text-xs text-muted-foreground tabular-nums hover:text-foreground"
      >
        {place}
      </button>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-start gap-1.5">
          {heading}
          {play}
          {topic && (
            <TheoryLink topic={topic} label={t("theory.learnMore")} testId="harmony-theory-link">
              <BookOpenIcon className="size-3.5" />
            </TheoryLink>
          )}
        </span>
        {note && <Prose text={note} musicKey={musicKey} className="text-muted-foreground" />}
      </div>
    </li>
  );
}

/** A small link to where the Theory tab explains something. */
function TheoryLink({
  topic,
  label,
  testId,
  children,
}: {
  topic: string;
  label: string;
  testId: string;
  children: ReactNode;
}) {
  const section = sectionOfTopic(topic);
  if (!section) return null;
  return (
    <Link
      to="/theory/$section"
      params={{ section: section.id }}
      search={{ topic }}
      className="mt-0.5 shrink-0 text-muted-foreground transition-colors hover:text-sky-300"
      title={label}
      aria-label={label}
      data-testid={testId}
      data-topic={topic}
    >
      {children}
    </Link>
  );
}
