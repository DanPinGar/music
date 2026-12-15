import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  GraduationCapIcon,
  ListMusicIcon,
  SearchIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CollapsibleSidebar } from "@/components/tab-sidebar";
import { chordSymbol, pitchName } from "@/features/harmony/notation";
import { RomanNumeral } from "@/features/harmony/roman-numeral";
import { keyInfo, keyName } from "@/features/library/musical-keys";
import { cn } from "@/lib/utils";
import { SECTIONS, sectionById } from "./content";
import { ExampleView } from "./example-view";
import { type AnalysedSong, type Occurrence, occurrencesOf } from "./occurrences";
import { folded, pick } from "./text";
import { TheoryText } from "./theory-text";
import type { Finder, Section, Topic } from "./topics";
import { useAnalysedSongs } from "./use-analysed-songs";

const LAST_KEY = "segno.theory.last";
/** How many places in the songs a topic lists before "show all". */
const FIRST_OCCURRENCES = 8;

interface TheorySearchEntry {
  readonly topic: Topic;
  readonly section: Section;
  readonly text: string;
}

const theorySearchCache = new Map<"es" | "en", readonly TheorySearchEntry[]>();

/** Lazily folds all theory topics once per language so search keystrokes stay O(topics). */
function theorySearchIndex(language: string): readonly TheorySearchEntry[] {
  const lang = language.startsWith("es") ? "es" : "en";
  const cached = theorySearchCache.get(lang);
  if (cached) return cached;
  const entries = SECTIONS.flatMap((section) =>
    section.topics.map((topic) => ({
      topic,
      section,
      text: folded(`${topic.title[lang]} ${topic.body[lang]}`),
    })),
  );
  theorySearchCache.set(lang, entries);
  return entries;
}

function lastSection(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

function rememberSection(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // Storage unavailable: the tab opens on the first section next time.
  }
}

/**
 * The Theory tab: everything needed to read the analyses, in sections to read in order, each
 * topic with examples to see and hear and the places in the user's songs where it shows up.
 */
export function TheoryPage({ sectionId, topicId }: { sectionId?: string; topicId?: string }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const section = sectionId ? sectionById(sectionId) : undefined;
  const { songs, pending } = useAnalysedSongs();
  const [query, setQuery] = useState("");
  const scroller = useRef<HTMLDivElement>(null);

  // Without a section in the address (or with an unknown one), open the last one read.
  useEffect(() => {
    if (section) return;
    const last = sectionById(lastSection() ?? "") ?? SECTIONS[0];
    if (last) {
      void navigate({ to: "/theory/$section", params: { section: last.id }, replace: true });
    }
  }, [section, navigate]);

  useEffect(() => {
    if (section) rememberSection(section.id);
  }, [section]);

  // Go to the topic asked for, or to the top of a new section.
  useEffect(() => {
    if (!section) return;
    const target = topicId ? document.getElementById(`topic-${topicId}`) : null;
    if (target) target.scrollIntoView({ block: "start" });
    else scroller.current?.scrollTo({ top: 0 });
  }, [section, topicId]);

  const found = useMemo(() => {
    const words = folded(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return null;
    return theorySearchIndex(i18n.language)
      .filter((entry) => words.every((word) => entry.text.includes(word)))
      .map(({ topic, section: owner }) => ({ topic, section: owner }));
  }, [query, i18n.language]);

  const index = section ? SECTIONS.indexOf(section) : -1;
  const previous = SECTIONS[index - 1];
  const next = SECTIONS[index + 1];

  return (
    <div className="flex h-full min-h-0" data-testid="theory-page">
      <CollapsibleSidebar
        id="theory"
        label={t("theory.sections")}
        title={t("theory.title")}
        subtitle={t("theory.subtitle")}
      >
        <label className="mx-1 mb-2 flex items-center gap-2 rounded-lg border border-input bg-background/50 px-2.5 py-1.5 text-sm transition-colors focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-ring/45">
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery("");
            }}
            placeholder={t("theory.search")}
            aria-label={t("theory.search")}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            data-testid="theory-search"
          />
        </label>
        {found ? (
          found.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">{t("theory.noMatches")}</p>
          ) : (
            found.map(({ topic, section: owner }) => (
              <Link
                key={topic.id}
                to="/theory/$section"
                params={{ section: owner.id }}
                search={{ topic: topic.id }}
                className="flex flex-col rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-muted"
                data-testid="theory-found"
                data-topic={topic.id}
              >
                <span className="truncate font-medium">{pick(topic.title, i18n.language)}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {pick(owner.title, i18n.language)}
                </span>
              </Link>
            ))
          )
        ) : (
          SECTIONS.map((candidate, number) => (
            <Link
              key={candidate.id}
              to="/theory/$section"
              params={{ section: candidate.id }}
              aria-current={candidate === section ? "page" : undefined}
              className={cn(
                "flex gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-all hover:bg-sidebar-accent/70",
                candidate === section && "bg-primary/14 text-primary ring-1 ring-primary/25",
              )}
              data-testid="theory-section-link"
              data-section={candidate.id}
            >
              <span
                className={cn(
                  "w-4 shrink-0 text-right text-xs leading-5 tabular-nums",
                  candidate === section ? "text-primary/80" : "text-muted-foreground",
                )}
              >
                {number + 1}
              </span>
              <span className="min-w-0 font-medium">{pick(candidate.title, i18n.language)}</span>
            </Link>
          ))
        )}
        <Link
          to="/exams"
          className="mt-auto flex items-center gap-2 rounded-md px-2 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <GraduationCapIcon className="size-4" />
          {t("theory.examsLink")}
        </Link>
      </CollapsibleSidebar>

      <div ref={scroller} className="min-w-0 flex-1 overflow-y-auto">
        {section && (
          <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-4">
            <header
              className="flex flex-col gap-2"
              data-testid="theory-section"
              data-section={section.id}
            >
              <span className="text-xs text-muted-foreground">
                {t("theory.sectionOf", { number: index + 1, count: SECTIONS.length })}
              </span>
              <h2 className="font-heading text-2xl font-semibold">
                {pick(section.title, i18n.language)}
              </h2>
              <p className="max-w-4xl text-sm text-muted-foreground">
                {pick(section.summary, i18n.language)}
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {section.topics.map((topic) => (
                  <Link
                    key={topic.id}
                    to="/theory/$section"
                    params={{ section: section.id }}
                    search={{ topic: topic.id }}
                    className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    {pick(topic.title, i18n.language)}
                  </Link>
                ))}
              </div>
            </header>

            {section.topics.map((topic) => (
              <TopicView
                key={topic.id}
                topic={topic}
                current={topic.id === topicId}
                songs={songs}
                pending={pending}
              />
            ))}

            <footer className="flex items-center gap-2 border-t pt-4 text-sm">
              {previous && <SectionStep section={previous} direction="previous" />}
              {next && <SectionStep section={next} direction="next" />}
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}

function SectionStep({ section, direction }: { section: Section; direction: "previous" | "next" }) {
  const { t, i18n } = useTranslation();
  const Icon = direction === "previous" ? ArrowLeftIcon : ArrowRightIcon;
  return (
    <Link
      to="/theory/$section"
      params={{ section: section.id }}
      className={cn(
        "flex items-center gap-2 rounded-md px-3 py-2 transition-colors hover:bg-muted",
        direction === "next" && "ml-auto flex-row-reverse text-right",
      )}
      data-testid={`theory-${direction}`}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" />
      <span className="flex flex-col">
        <span className="text-xs text-muted-foreground">{t(`theory.${direction}`)}</span>
        <span className="font-medium">{pick(section.title, i18n.language)}</span>
      </span>
    </Link>
  );
}

function TopicView({
  topic,
  current,
  songs,
  pending,
}: {
  topic: Topic;
  current: boolean;
  songs: readonly AnalysedSong[];
  pending: boolean;
}) {
  const { t, i18n } = useTranslation();
  return (
    <section
      id={`topic-${topic.id}`}
      className={cn(
        "studio-card flex scroll-mt-4 flex-col gap-3.5 rounded-xl p-5 ring-1 ring-border",
        current && "ring-2 ring-primary/60",
      )}
      data-testid="theory-topic"
      data-topic={topic.id}
    >
      <h3 className="font-heading text-lg font-semibold">{pick(topic.title, i18n.language)}</h3>
      <TheoryText text={pick(topic.body, i18n.language)} className="max-w-4xl" />
      {topic.examples && topic.examples.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {topic.examples.map((spec, index) => (
            <ExampleView
              // Examples never reorder.
              // biome-ignore lint/suspicious/noArrayIndexKey: the place is the example's name
              key={index}
              id={`${topic.id}#${index}`}
              spec={spec}
            />
          ))}
        </div>
      )}
      {topic.scales && (
        <Link
          to="/harmony"
          search={{ view: "scales" }}
          className="flex w-fit items-center gap-2 text-sm text-sky-300 hover:underline"
          data-testid="theory-scales-link"
        >
          <ListMusicIcon className="size-4" />
          {t("theory.scalesLink")}
        </Link>
      )}
      {topic.find && <Occurrences finder={topic.find} songs={songs} pending={pending} />}
    </section>
  );
}

/** The places in the user's analyses where a topic shows up, each a link to its bar. */
function Occurrences({
  finder,
  songs,
  pending,
}: {
  finder: Finder;
  songs: readonly AnalysedSong[];
  pending: boolean;
}) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const found = useMemo(() => occurrencesOf(finder, songs), [finder, songs]);
  const shown = all ? found : found.slice(0, FIRST_OCCURRENCES);
  return (
    <div className="flex flex-col gap-1.5 border-t pt-3" data-testid="theory-occurrences">
      <h4 className="text-xs font-medium text-muted-foreground">
        {t("theory.inSongs")}
        {found.length > 0 && ` · ${found.length}`}
      </h4>
      {found.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {pending ? t("theory.searching") : t("theory.notInSongs")}
        </p>
      ) : (
        <ul className="flex flex-col">
          {shown.map((occurrence) => (
            <OccurrenceLink
              key={`${occurrence.videoId}:${occurrence.section}:${occurrence.bar}:${occurrence.beat}:${occurrence.symbol ?? occurrence.pitch ?? occurrence.key ?? ""}`}
              occurrence={occurrence}
            />
          ))}
        </ul>
      )}
      {!all && found.length > FIRST_OCCURRENCES && (
        <button
          type="button"
          className="w-fit text-xs text-sky-300 hover:underline"
          onClick={() => setAll(true)}
        >
          {t("theory.showAll", { count: found.length })}
        </button>
      )}
    </div>
  );
}

function OccurrenceLink({ occurrence }: { occurrence: Occurrence }) {
  const { t, i18n } = useTranslation();
  const place =
    occurrence.beat !== 1
      ? t("harmony.barBeat", {
          bar: occurrence.bar,
          beat: occurrence.beat.toLocaleString(i18n.language),
        })
      : t("harmony.bar", { bar: occurrence.bar });
  const info = occurrence.key ? keyInfo(occurrence.key) : null;
  const key = info ? keyName(info, i18n.language) : occurrence.key;
  return (
    <li>
      <Link
        to="/harmony/$videoId"
        params={{ videoId: occurrence.videoId }}
        search={{ section: occurrence.section, bar: occurrence.bar }}
        className="flex flex-wrap items-baseline gap-x-2 rounded px-1.5 py-1 text-sm transition-colors hover:bg-muted"
        data-testid="theory-occurrence"
        data-video-id={occurrence.videoId}
        data-bar={occurrence.bar}
      >
        <span className="font-medium">{occurrence.song}</span>
        <span className="text-xs text-muted-foreground">
          {occurrence.label} · {place}
        </span>
        {occurrence.symbol && <span className="font-medium">{chordSymbol(occurrence.symbol)}</span>}
        {occurrence.numeral && <RomanNumeral numeral={occurrence.numeral} />}
        {occurrence.pitch && (
          <span className="text-xs">{pitchName(occurrence.pitch, i18n.language)}</span>
        )}
        {key && (
          <span className="text-xs text-muted-foreground">
            {occurrence.symbol ? t("harmony.inKey", { key }) : `→ ${key}`}
          </span>
        )}
      </Link>
    </li>
  );
}
