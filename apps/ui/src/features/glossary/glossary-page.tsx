import { Link } from "@tanstack/react-router";
import { BookOpenIcon, GraduationCapIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CollapsibleSidebar } from "@/components/tab-sidebar";
import { sectionOfTopic, topicById } from "@/features/theory/content";
import { ExampleView } from "@/features/theory/example-view";
import { folded, pick } from "@/features/theory/text";
import { TheoryText } from "@/features/theory/theory-text";
import { useAnalysedSongs } from "@/features/theory/use-analysed-songs";
import { cn } from "@/lib/utils";
import { type Mention, mentionsOf } from "./find-terms";
import { CATEGORIES, type CategoryId, TERMS, type Term, termById } from "./terms";

/** How many places in the songs an entry lists before "show all". */
const FIRST_MENTIONS = 6;

/** The terms of a category in alphabetical order of their headword in `language`. */
function sorted(terms: readonly Term[], language: string): Term[] {
  return [...terms].sort((a, b) =>
    pick(a.title, language).localeCompare(pick(b.title, language), language),
  );
}

interface GlossarySearchEntry {
  readonly term: Term;
  readonly text: string;
}

const glossarySearchCache = new Map<"es" | "en", readonly GlossarySearchEntry[]>();

/** Lazily folds glossary search text once per language so keystrokes do not re-normalize entries. */
function glossarySearchIndex(language: string): readonly GlossarySearchEntry[] {
  const lang = language.startsWith("es") ? "es" : "en";
  const cached = glossarySearchCache.get(lang);
  if (cached) return cached;
  const entries = TERMS.map((candidate) => ({
    term: candidate,
    text: folded(
      [candidate.title.es, candidate.title.en, ...candidate.forms, candidate.short[lang]].join(" "),
    ),
  }));
  glossarySearchCache.set(lang, entries);
  return entries;
}

/**
 * The Glossary tab: the words and concepts the analyses and the theory use (vamp, stride,
 * stretto, morendo…), by category, each with what it means, an example to hear when it helps,
 * related words, and the places in the user's analyses that use it.
 */
export function GlossaryPage({ termId }: { termId?: string }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const term = termId ? termById(termId) : undefined;
  // The category shown is the term's, until another is chosen while that term is in the address.
  const [chosen, setChosen] = useState<{ term?: string; category: CategoryId } | null>(null);
  const category = chosen && chosen.term === termId ? chosen.category : (term?.category ?? "jazz");
  const [query, setQuery] = useState("");
  const { songs, pending } = useAnalysedSongs();
  const mentions = useMemo(() => mentionsOf(songs), [songs]);
  const scroller = useRef<HTMLDivElement>(null);

  // Go to the term in the address.
  useEffect(() => {
    const target = term ? document.getElementById(`term-${term.id}`) : null;
    if (target) target.scrollIntoView({ block: "start" });
    else scroller.current?.scrollTo({ top: 0 });
  }, [term]);
  const choose = (next: CategoryId) => {
    setChosen({ term: termId, category: next });
    scroller.current?.scrollTo({ top: 0 });
  };

  const found = useMemo(() => {
    const words = folded(query).split(/\s+/).filter(Boolean);
    if (words.length === 0) return null;
    return sorted(
      glossarySearchIndex(language)
        .filter((entry) => words.every((word) => entry.text.includes(word)))
        .map((entry) => entry.term),
      language,
    );
  }, [query, language]);

  const termsByCategory = useMemo(() => {
    const grouped = new Map<CategoryId, Term[]>();
    for (const owner of CATEGORIES) grouped.set(owner.id, []);
    for (const candidate of TERMS) grouped.get(candidate.category)?.push(candidate);
    for (const [id, list] of grouped) grouped.set(id, sorted(list, language));
    return grouped;
  }, [language]);

  const shown = termsByCategory.get(category) ?? [];

  return (
    <div className="flex h-full min-h-0" data-testid="glossary-page">
      <CollapsibleSidebar
        id="glossary"
        label={t("glossary.terms")}
        title={t("glossary.title")}
        subtitle={t("glossary.subtitle")}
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
            placeholder={t("glossary.search")}
            aria-label={t("glossary.search")}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
            data-testid="glossary-search"
          />
        </label>
        {found ? (
          found.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">{t("glossary.noMatches")}</p>
          ) : (
            found.map((candidate) => (
              <TermLink
                key={candidate.id}
                term={candidate}
                current={candidate === term}
                onPick={() => setChosen(null)}
              />
            ))
          )
        ) : (
          CATEGORIES.map((owner) => (
            <div key={owner.id} className="flex flex-col">
              <h2 className="px-2 pt-2 pb-0.5 text-xs font-medium text-muted-foreground">
                {pick(owner.title, language)}
              </h2>
              {(termsByCategory.get(owner.id) ?? []).map((candidate) => (
                <TermLink
                  key={candidate.id}
                  term={candidate}
                  current={candidate === term}
                  onPick={() => setChosen(null)}
                />
              ))}
            </div>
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
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-4">
          <header className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((owner) => (
              <button
                key={owner.id}
                type="button"
                aria-pressed={owner.id === category}
                onClick={() => choose(owner.id)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all hover:bg-accent/70",
                  owner.id === category
                    ? "border-primary/50 bg-primary/14 text-primary"
                    : "border-border/80 bg-card/50 text-muted-foreground hover:text-foreground",
                )}
                data-testid="glossary-category"
                data-category={owner.id}
              >
                {pick(owner.title, language)}
              </button>
            ))}
          </header>
          {shown.map((candidate) => (
            <Entry
              key={candidate.id}
              term={candidate}
              current={candidate === term}
              mentions={mentions.get(candidate.id) ?? []}
              pending={pending}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function TermLink({
  term,
  current,
  onPick,
}: {
  term: Term;
  current: boolean;
  /** Called when it is clicked, before the address changes. */
  onPick: () => void;
}) {
  const { i18n } = useTranslation();
  return (
    <Link
      to="/glossary"
      search={{ term: term.id }}
      onClick={() => {
        onPick();
        // Already in the address: nothing navigates, so scroll to it once its category shows.
        if (current) {
          requestAnimationFrame(() =>
            document.getElementById(`term-${term.id}`)?.scrollIntoView({ block: "start" }),
          );
        }
      }}
      aria-current={current ? "page" : undefined}
      className={cn(
        "truncate rounded-lg px-2.5 py-1 text-sm transition-all hover:bg-sidebar-accent/70",
        current && "bg-primary/14 font-medium text-primary ring-1 ring-primary/25",
      )}
      data-testid="glossary-term-link"
      data-term={term.id}
    >
      {pick(term.title, i18n.language)}
    </Link>
  );
}

/** One entry: the word, what it means, more about it, an example, related words and songs. */
function Entry({
  term,
  current,
  mentions,
  pending,
}: {
  term: Term;
  current: boolean;
  mentions: readonly Mention[];
  pending: boolean;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const title = pick(term.title, language);
  const other = pick(term.title, language.startsWith("es") ? "en" : "es");
  const topic = term.topic ? topicById(term.topic) : undefined;
  const topicSection = term.topic ? sectionOfTopic(term.topic) : undefined;
  return (
    <article
      id={`term-${term.id}`}
      className={cn(
        "studio-card flex scroll-mt-4 flex-col gap-2.5 rounded-xl p-5 ring-1 ring-border",
        current && "ring-2 ring-primary/60",
      )}
      data-testid="glossary-entry"
      data-term={term.id}
      data-current={current || undefined}
    >
      <header className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="font-heading text-lg font-semibold">{title}</h3>
        {other !== title && <span className="text-sm text-muted-foreground">{other}</span>}
      </header>
      <p className="max-w-4xl text-sm">{pick(term.short, language)}.</p>
      {term.body && (
        <TheoryText
          text={pick(term.body, language)}
          skipTerm={term.id}
          className="max-w-4xl text-muted-foreground"
        />
      )}
      {term.example && (
        <ExampleView id={`glossary:${term.id}`} spec={term.example} className="max-w-xl" />
      )}
      {(topic || (term.see && term.see.length > 0)) && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {topic && topicSection && (
            <Link
              to="/theory/$section"
              params={{ section: topicSection.id }}
              search={{ topic: topic.id }}
              className="mr-2 flex items-center gap-1.5 text-sky-300 hover:underline"
              data-testid="glossary-theory-link"
              data-topic={topic.id}
            >
              <BookOpenIcon className="size-3.5" />
              {t("glossary.inTheory", { topic: pick(topic.title, language) })}
            </Link>
          )}
          {term.see && term.see.length > 0 && (
            <span className="text-muted-foreground">{t("glossary.seeAlso")}</span>
          )}
          {term.see?.map((id) => {
            const related = termById(id);
            return related ? (
              <Link
                key={id}
                to="/glossary"
                search={{ term: id }}
                className="rounded-full border px-2 py-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                data-testid="glossary-see"
                data-term={id}
              >
                {pick(related.title, language)}
              </Link>
            ) : null;
          })}
        </div>
      )}
      <Mentions mentions={mentions} pending={pending} />
    </article>
  );
}

/** The places in the user's analyses whose text uses the word, each a link to its bar. */
function Mentions({ mentions, pending }: { mentions: readonly Mention[]; pending: boolean }) {
  const { t, i18n } = useTranslation();
  const [all, setAll] = useState(false);
  if (mentions.length === 0 && !pending) return null;
  const shown = all ? mentions : mentions.slice(0, FIRST_MENTIONS);
  return (
    <div className="flex flex-col gap-1 border-t pt-2.5" data-testid="glossary-mentions">
      <h4 className="text-xs font-medium text-muted-foreground">
        {t("theory.inSongs")}
        {mentions.length > 0 && ` · ${mentions.length}`}
      </h4>
      {mentions.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("theory.searching")}</p>
      ) : (
        <ul className="flex flex-col">
          {shown.map((mention) => (
            <li key={`${mention.videoId}:${mention.section}:${mention.bar}`}>
              <Link
                to="/harmony/$videoId"
                params={{ videoId: mention.videoId }}
                search={{ section: mention.section, bar: mention.bar }}
                className="flex flex-wrap items-baseline gap-x-2 rounded px-1.5 py-1 text-sm transition-colors hover:bg-muted"
                data-testid="glossary-mention"
                data-video-id={mention.videoId}
                data-bar={mention.bar}
              >
                <span className="font-medium">{mention.song}</span>
                <span className="text-xs text-muted-foreground">
                  {mention.label} ·{" "}
                  {mention.beat !== 1
                    ? t("harmony.barBeat", {
                        bar: mention.bar,
                        beat: mention.beat.toLocaleString(i18n.language),
                      })
                    : t("harmony.bar", { bar: mention.bar })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!all && mentions.length > FIRST_MENTIONS && (
        <button
          type="button"
          className="w-fit text-xs text-sky-300 hover:underline"
          onClick={() => setAll(true)}
        >
          {t("theory.showAll", { count: mentions.length })}
        </button>
      )}
    </div>
  );
}
