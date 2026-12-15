import { Link } from "@tanstack/react-router";
import {
  BookAIcon,
  BookOpenIcon,
  CheckIcon,
  EarIcon,
  FileMusicIcon,
  GraduationCapIcon,
  LandmarkIcon,
  ListPlusIcon,
  RepeatIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useCommands } from "@/commands/commands-context";
import type { Command } from "@/commands/registry";
import { Shortcut } from "@/commands/shortcut";
import { Button } from "@/components/ui/button";
import type { SongMeta } from "@/features/history/match";
import { sectionOfTopic } from "@/features/theory/content";
import { ExampleView, playExample, toggleExample } from "@/features/theory/example-view";
import type { AnalysedSong } from "@/features/theory/occurrences";
import { pick } from "@/features/theory/text";
import { TheoryText } from "@/features/theory/theory-text";
import { useAnalysedSongs } from "@/features/theory/use-analysed-songs";
import { cn } from "@/lib/utils";
import { customQuestionsStore, toExamQuestion } from "./custom-questions";
import { CustomQuestionsDialog } from "./custom-questions-dialog";
import {
  answered,
  answerQuestion,
  awaitingAnswer,
  clearHistory,
  examStore,
  historyStore,
  leaveExam,
  nextQuestion,
  resultOf,
  startExam,
  statsOf,
} from "./exam-store";
import {
  ALL_AREAS,
  areaTitle,
  buildExam,
  CUSTOM_AREA,
  type ExamSettings,
  hasQuestions,
  type Question,
  reshuffled,
  SONGS_AREA,
} from "./questions";
import { randomFrom } from "./random";
import { clearSrs, dueCards, srsStore } from "./spaced-repetition";

const SETTINGS_KEY = "segno.exams.settings";
const COUNTS = [5, 10, 20, 40] as const;
const DEFAULT_SETTINGS: ExamSettings = { areas: ALL_AREAS, count: 10, ear: false };

function storedSettings(): ExamSettings {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    if (stored && typeof stored === "object") {
      const { areas, count, ear } = stored as Partial<ExamSettings>;
      return {
        areas: Array.isArray(areas) ? ALL_AREAS.filter((area) => areas.includes(area)) : ALL_AREAS,
        count: COUNTS.find((option) => option === count) ?? DEFAULT_SETTINGS.count,
        ear: ear === true,
      };
    }
  } catch {
    // Unreadable: the defaults.
  }
  return DEFAULT_SETTINGS;
}

function storeSettings(settings: ExamSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the defaults next time.
  }
}

/** What the note player knows a question's example by. */
function exampleId(question: Question): string {
  return `exam:${question.id}`;
}

/** Keys 1–4 answer, Enter or N goes on, P plays the example. */
function useExamCommands(): void {
  const commands = useMemo<Command[]>(
    () => [
      {
        id: "exams.answer",
        title: "commands.answerQuestion",
        group: "exams",
        keys: ["1", "2", "3", "4"],
        enabled: awaitingAnswer,
        run: (trigger) => answerQuestion(Number(trigger?.binding ?? 0) - 1),
      },
      {
        id: "exams.next",
        title: "commands.nextQuestion",
        group: "exams",
        keys: ["Enter", "N"],
        enabled: answered,
        run: nextQuestion,
      },
      {
        id: "exams.play",
        title: "commands.playExample",
        group: "exams",
        keys: ["P"],
        enabled: () => {
          const { questions, index, finished } = examStore.getState();
          return !finished && questions[index]?.example !== undefined;
        },
        run: () => {
          const { questions, index } = examStore.getState();
          const question = questions[index];
          if (question?.example) toggleExample(exampleId(question), question.example);
        },
      },
    ],
    [],
  );
  useCommands(commands);
}

/**
 * The Exams tab: questions to review the theory and the user's own analyses. First the areas
 * and how many questions; then one question at a time, with the answer explained and links to
 * the theory and to the bar of the song; then the score, area by area, and the mistakes to try
 * again. Past exams are kept to see progress.
 */
export function ExamPage() {
  const { questions, finished } = useStore(examStore);
  const [settings, setSettings] = useState(storedSettings);
  const updateSettings = (next: Partial<ExamSettings>) => {
    setSettings((current) => {
      const merged = { ...current, ...next };
      storeSettings(merged);
      return merged;
    });
  };
  const songsSelected = settings.areas.includes(SONGS_AREA);
  const { songs, videos, pending } = useAnalysedSongs({
    enabled: questions.length === 0 && songsSelected,
  });
  useExamCommands();
  return (
    <div className="h-full overflow-y-auto" data-testid="exam-page">
      <div className="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-4">
        {questions.length === 0 ? (
          <ExamSetup
            settings={settings}
            onUpdate={updateSettings}
            songs={songs}
            videos={videos}
            pending={pending}
          />
        ) : finished ? (
          <ExamResults />
        ) : (
          <ExamQuestion />
        )}
      </div>
    </div>
  );
}

function ExamSetup({
  settings,
  onUpdate,
  songs,
  videos,
  pending,
}: {
  settings: ExamSettings;
  onUpdate: (next: Partial<ExamSettings>) => void;
  songs: readonly AnalysedSong[];
  videos: readonly SongMeta[];
  pending: boolean;
}) {
  const { t, i18n } = useTranslation();
  const [customOpen, setCustomOpen] = useState(false);
  const [confirmClearSrs, setConfirmClearSrs] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const customRaw = useStore(customQuestionsStore);
  const custom = useMemo(() => customRaw.map(toExamQuestion), [customRaw]);
  const srsCards = useStore(srsStore);

  useEffect(() => {
    const refresh = () => setNow(new Date());
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const due = useMemo(() => dueCards(srsCards, now), [srsCards, now]);
  const update = onUpdate;
  const toggle = (area: string) =>
    update({
      areas: settings.areas.includes(area)
        ? settings.areas.filter((other) => other !== area)
        : ALL_AREAS.filter((other) => other === area || settings.areas.includes(other)),
    });
  const hasAnalysedVideos = useMemo(() => videos.some((video) => video.has_harmony), [videos]);
  const usable = settings.areas.filter((area) => hasQuestions(area, songs, videos, custom));
  const start = () =>
    startExam(buildExam({ ...settings, areas: usable }, songs, Date.now(), videos, custom));
  const startDueReview = () => {
    if (due.length === 0) return;
    const rng = randomFrom(Date.now());
    const batch = due.slice(0, settings.count).map((card) => reshuffled(card.question, rng));
    startExam(batch);
  };

  return (
    <>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="flex items-center gap-2.5 font-heading text-2xl font-semibold tracking-tight">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/14 text-primary ring-1 ring-primary/25">
              <GraduationCapIcon className="size-4.5" />
            </span>
            {t("exams.title")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("exams.subtitle")}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setCustomOpen(true)}
          data-testid="exam-custom-manage"
        >
          <ListPlusIcon />
          {t("exams.customManage", { count: customRaw.length })}
        </Button>
      </header>

      <section className="studio-card flex flex-col gap-4 rounded-xl p-5 ring-1 ring-border">
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-3">
            <h2 className="text-sm font-medium">{t("exams.areas")}</h2>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => update({ areas: ALL_AREAS })}
              data-testid="exam-areas-all"
            >
              {t("exams.allAreas")}
            </button>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => update({ areas: [] })}
              data-testid="exam-areas-none"
            >
              {t("exams.noAreas")}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {ALL_AREAS.map((area) => {
              const on = settings.areas.includes(area);
              const ready = hasQuestions(area, songs, videos, custom);
              const selectable = ready || (area === SONGS_AREA && !on && hasAnalysedVideos);
              return (
                <button
                  key={area}
                  type="button"
                  aria-pressed={on && ready}
                  disabled={!selectable}
                  onClick={() => toggle(area)}
                  title={
                    area === SONGS_AREA && !selectable
                      ? t(pending ? "exams.songsLoading" : "exams.songsNone")
                      : area === CUSTOM_AREA && !ready
                        ? t("exams.customNone")
                        : undefined
                  }
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs font-medium transition-all hover:bg-accent/70 disabled:opacity-45",
                    on && ready
                      ? "border-primary/50 bg-primary/14 text-primary"
                      : "border-border/80 bg-background/40 text-muted-foreground hover:text-foreground",
                  )}
                  data-testid="exam-area"
                  data-area={area}
                >
                  {pick(areaTitle(area), i18n.language)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium">{t("exams.count")}</span>
            <div className="flex rounded-lg border border-border/80 bg-background/55 p-0.5">
              {COUNTS.map((count) => (
                <button
                  key={count}
                  type="button"
                  aria-pressed={settings.count === count}
                  onClick={() => update({ count })}
                  className={cn(
                    "rounded-md px-2.5 py-0.5 text-sm font-medium tabular-nums transition-all",
                    settings.count === count
                      ? "bg-primary/16 text-primary ring-1 ring-primary/30"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  data-testid="exam-count"
                  data-count={count}
                >
                  {count}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm" title={t("exams.earHint")}>
            <input
              type="checkbox"
              checked={settings.ear}
              onChange={(event) => update({ ear: event.target.checked })}
              className="size-4 accent-primary"
              data-testid="exam-ear"
            />
            <EarIcon className="size-4 text-muted-foreground" />
            {t("exams.ear")}
          </label>
          <Button
            className="ml-auto"
            disabled={usable.length === 0}
            onClick={start}
            data-testid="exam-start"
          >
            {t("exams.start")}
          </Button>
        </div>
        {settings.ear && <p className="text-xs text-muted-foreground">{t("exams.earHint")}</p>}
      </section>

      {srsCards.length > 0 && (
        <section
          className={cn(
            "studio-card flex flex-wrap items-center justify-between gap-3 rounded-xl px-5 py-3.5 ring-1",
            due.length > 0 ? "ring-primary/35" : "ring-border",
          )}
          data-testid="exam-srs"
        >
          <div className="flex items-start gap-2.5">
            <RepeatIcon
              className={cn(
                "mt-0.5 size-4 shrink-0",
                due.length > 0 ? "text-primary" : "text-muted-foreground",
              )}
            />
            <div className="flex flex-col gap-0.5">
              <h2 className="text-sm font-medium">{t("exams.srsTitle")}</h2>
              <p className="text-xs text-muted-foreground">
                {due.length > 0
                  ? t("exams.srsDue", { due: due.length, total: srsCards.length })
                  : t("exams.srsCaughtUp", { total: srsCards.length })}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {confirmClearSrs ? (
              <span className="inline-flex items-center gap-2 text-xs">
                <button
                  type="button"
                  className="font-medium text-destructive hover:underline"
                  onClick={() => {
                    clearSrs();
                    setConfirmClearSrs(false);
                  }}
                  data-testid="exam-srs-clear-confirm"
                >
                  {t("exams.srsClearConfirm")}
                </button>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setConfirmClearSrs(false)}
                >
                  {t("comments.cancel")}
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={() => setConfirmClearSrs(true)}
                data-testid="exam-srs-clear"
              >
                {t("exams.srsClear")}
              </button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={due.length === 0}
              onClick={startDueReview}
              data-testid="exam-srs-start"
            >
              {t("exams.srsStart", { count: Math.min(due.length, settings.count) })}
            </Button>
          </div>
        </section>
      )}

      <History />
      <CustomQuestionsDialog open={customOpen} onOpenChange={setCustomOpen} />
    </>
  );
}

/** Past exams and the share of right answers per area. */
function History() {
  const { t, i18n } = useTranslation();
  const records = useStore(historyStore);
  const [confirmClear, setConfirmClear] = useState(false);
  const stats = useMemo(() => statsOf(records), [records]);
  const date = useMemo(
    () => new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" }),
    [i18n.language],
  );
  if (records.length === 0) {
    return <p className="text-sm text-muted-foreground">{t("exams.historyNone")}</p>;
  }
  return (
    <section className="grid gap-6 md:grid-cols-2" data-testid="exam-history">
      <div className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">{t("exams.stats")}</h2>
        <ul className="flex flex-col gap-1.5">
          {ALL_AREAS.filter((area) => stats.has(area)).map((area) => {
            const [correct, total] = stats.get(area) ?? [0, 0];
            return (
              <li key={area} className="flex flex-col gap-0.5 text-sm">
                <span className="flex justify-between gap-2">
                  <span>{pick(areaTitle(area), i18n.language)}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {correct}/{total}
                  </span>
                </span>
                <Meter value={total > 0 ? correct / total : 0} />
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-medium">{t("exams.history")}</h2>
          {confirmClear ? (
            <span className="inline-flex items-center gap-2 text-xs">
              <button
                type="button"
                className="font-medium text-destructive hover:underline"
                onClick={() => {
                  clearHistory();
                  setConfirmClear(false);
                }}
                data-testid="exam-history-clear-confirm"
              >
                {t("exams.clearConfirm")}
              </button>
              <button
                type="button"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setConfirmClear(false)}
              >
                {t("comments.cancel")}
              </button>
            </span>
          ) : (
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setConfirmClear(true)}
              data-testid="exam-history-clear"
            >
              {t("exams.clear")}
            </button>
          )}
        </div>
        <ul className="flex flex-col text-sm">
          {records.slice(0, 12).map((record) => (
            <li key={record.at} className="flex justify-between gap-2 border-b py-1 last:border-0">
              <span className="text-muted-foreground">{date.format(new Date(record.at))}</span>
              <span className="tabular-nums">
                {t("exams.score", { correct: record.correct, total: record.total })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * A bar filled to `value` (0 to 1). A score is green when most answers are right, amber and
 * then red as fewer are; progress is plain.
 */
function Meter({ value, score = true }: { value: number; score?: boolean }) {
  return (
    <span className="h-1.5 overflow-hidden rounded-full bg-muted">
      <span
        className={cn(
          "block h-full rounded-full",
          !score
            ? "bg-primary"
            : value >= 0.8
              ? "bg-emerald-400"
              : value >= 0.5
                ? "bg-amber-400"
                : "bg-rose-400",
        )}
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </span>
  );
}

function ExamQuestion() {
  const { t, i18n } = useTranslation();
  const { questions, answers, index } = useStore(examStore);
  const question = questions[index];
  const chosen = answers[index] ?? null;
  const next = useRef<HTMLButtonElement>(null);

  // A question by ear plays as it appears.
  useEffect(() => {
    if (question?.ear && question.example) playExample(exampleId(question), question.example);
  }, [question]);
  // Once answered, Enter (or a click) goes on.
  useEffect(() => {
    if (chosen !== null) next.current?.focus();
  }, [chosen]);

  if (!question) return null;
  const isAnswered = chosen !== null;
  const right = chosen === question.answer;
  const last = index + 1 === questions.length;
  const language = i18n.language;

  return (
    <article
      className="flex flex-col gap-5"
      data-testid="exam-question"
      data-index={index}
      data-area={question.area}
      data-answered={isAnswered}
    >
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-3 text-sm">
          <span className="font-medium tabular-nums">
            {t("exams.question", { number: index + 1, count: questions.length })}
          </span>
          <span className="text-muted-foreground">{pick(areaTitle(question.area), language)}</span>
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto text-muted-foreground"
            onClick={leaveExam}
            data-testid="exam-quit"
          >
            <XIcon />
            {t("exams.quit")}
          </Button>
        </div>
        <Meter value={(index + (isAnswered ? 1 : 0)) / questions.length} score={false} />
      </header>

      <TheoryText text={pick(question.prompt, language)} terms={false} className="text-base" />

      {question.example && (
        <ExampleView
          key={question.id}
          id={exampleId(question)}
          spec={question.example}
          hidden={question.ear === true && !isAnswered}
        />
      )}

      <ol className="grid gap-2 sm:grid-cols-2">
        {question.options.map((option, choice) => {
          const result = !isAnswered
            ? undefined
            : choice === question.answer
              ? "right"
              : choice === chosen
                ? "wrong"
                : "other";
          return (
            // Options never reorder while shown.
            // biome-ignore lint/suspicious/noArrayIndexKey: the place is the option's number
            <li key={choice}>
              <button
                type="button"
                disabled={isAnswered}
                onClick={() => answerQuestion(choice)}
                className={cn(
                  "flex h-full w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors",
                  !isAnswered && "hover:border-primary/60 hover:bg-muted/60",
                  result === "right" && "border-emerald-400/70 bg-emerald-400/10",
                  result === "wrong" && "border-rose-400/70 bg-rose-400/10",
                  result === "other" && "opacity-60",
                )}
                data-testid="exam-option"
                data-index={choice}
                data-result={result}
              >
                <Shortcut binding={String(choice + 1)} className="mt-px" />
                <TheoryText text={pick(option, language)} inline terms={false} className="flex-1" />
                {result === "right" && <CheckIcon className="size-4 text-emerald-400" />}
                {result === "wrong" && <XIcon className="size-4 text-rose-400" />}
              </button>
            </li>
          );
        })}
      </ol>

      {isAnswered ? (
        <section
          className={cn(
            "flex flex-col gap-3 rounded-lg border p-4",
            right ? "border-emerald-400/40 bg-emerald-400/5" : "border-rose-400/40 bg-rose-400/5",
          )}
          data-testid="exam-feedback"
          data-correct={right}
        >
          <p className={cn("font-medium", right ? "text-emerald-300" : "text-rose-300")}>
            {right ? t("exams.right") : t("exams.wrong")}
          </p>
          {question.explanation && (
            <TheoryText
              text={pick(question.explanation, language)}
              className="text-muted-foreground"
            />
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <QuestionLinks question={question} />
            <Button ref={next} className="ml-auto" onClick={nextQuestion} data-testid="exam-next">
              {last ? t("exams.finish") : t("exams.next")}
              <Shortcut binding="Enter" />
            </Button>
          </div>
        </section>
      ) : (
        <p className="text-xs text-muted-foreground">{t("exams.keys")}</p>
      )}
    </article>
  );
}

/** Where to read more about a question: its theory topic, and the bar of the song it is about. */
function QuestionLinks({ question }: { question: Question }) {
  const { t } = useTranslation();
  const section = question.topic ? sectionOfTopic(question.topic) : undefined;
  return (
    <>
      {section && question.topic && (
        <Link
          to="/theory/$section"
          params={{ section: section.id }}
          search={{ topic: question.topic }}
          className="flex items-center gap-1.5 text-sky-300 hover:underline"
          data-testid="exam-theory-link"
        >
          <BookOpenIcon className="size-4" />
          {t("exams.learnMore")}
        </Link>
      )}
      {question.place && (
        <Link
          to="/harmony/$videoId"
          params={{ videoId: question.place.videoId }}
          search={{ section: question.place.section, bar: question.place.bar }}
          className="flex items-center gap-1.5 text-sky-300 hover:underline"
          data-testid="exam-analysis-link"
        >
          <FileMusicIcon className="size-4" />
          {t("exams.openAnalysis")}
        </Link>
      )}
      {question.term && (
        <Link
          to="/glossary"
          search={{ term: question.term }}
          className="flex items-center gap-1.5 text-sky-300 hover:underline"
          data-testid="exam-glossary-link"
        >
          <BookAIcon className="size-4" />
          {t("exams.glossaryLink")}
        </Link>
      )}
      {question.history && (
        <Link
          to="/history/$period"
          params={{ period: question.history.period }}
          search={{
            ...(question.history.style && { style: question.history.style }),
            ...(question.history.musician && { musician: question.history.musician }),
          }}
          className="flex items-center gap-1.5 text-sky-300 hover:underline"
          data-testid="exam-history-link"
        >
          <LandmarkIcon className="size-4" />
          {t("exams.historyLink")}
        </Link>
      )}
    </>
  );
}

function ExamResults() {
  const { t, i18n } = useTranslation();
  const { questions, answers } = useStore(examStore);
  const result = useMemo(() => resultOf(questions, answers), [questions, answers]);
  const mistakes = questions.filter((question, index) => answers[index] !== question.answer);
  const share = result.total > 0 ? result.correct / result.total : 0;
  const language = i18n.language;
  const again = () => {
    const rng = randomFrom(Date.now());
    startExam(rng.shuffle(mistakes).map((question) => reshuffled(question, rng)));
  };

  return (
    <article
      className="flex flex-col gap-6"
      data-testid="exam-results"
      data-correct={result.correct}
      data-total={result.total}
    >
      <header className="studio-card relative flex flex-col items-center gap-2 overflow-hidden rounded-xl p-7 text-center ring-1 ring-border">
        <div
          className="pointer-events-none absolute -top-20 left-1/2 size-64 -translate-x-1/2 rounded-full bg-primary/12 blur-3xl"
          aria-hidden="true"
        />
        <span className="relative font-heading text-4xl font-semibold tracking-tight tabular-nums">
          {t("exams.score", { correct: result.correct, total: result.total })}
        </span>
        <span className="relative text-sm text-muted-foreground">
          {t("exams.percent", { percent: Math.round(share * 100) })}
        </span>
        <div className="relative flex gap-2 pt-2">
          {mistakes.length > 0 && (
            <Button variant="outline" onClick={again} data-testid="exam-repeat">
              <RotateCcwIcon />
              {t("exams.repeat", { count: mistakes.length })}
            </Button>
          )}
          <Button onClick={leaveExam} data-testid="exam-new">
            {t("exams.again")}
          </Button>
        </div>
      </header>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">{t("exams.byArea")}</h2>
        <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
          {Object.entries(result.areas).map(([area, [correct, total]]) => (
            <li key={area} className="flex flex-col gap-0.5 text-sm">
              <span className="flex justify-between gap-2">
                <span>{pick(areaTitle(area), language)}</span>
                <span className="text-muted-foreground tabular-nums">
                  {correct}/{total}
                </span>
              </span>
              <Meter value={total > 0 ? correct / total : 0} />
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">{t("exams.review")}</h2>
        <ol className="flex flex-col gap-2">
          {questions.map((question, index) => {
            const chosen = answers[index];
            const right = chosen === question.answer;
            const chosenText = chosen != null ? question.options[chosen] : undefined;
            const answerText = question.options[question.answer];
            return (
              <li
                key={question.id}
                className="flex gap-3 rounded-lg border px-3 py-2 text-sm"
                data-testid="exam-review"
                data-correct={right}
              >
                {right ? (
                  <CheckIcon className="mt-0.5 size-4 shrink-0 text-emerald-400" />
                ) : (
                  <XIcon className="mt-0.5 size-4 shrink-0 text-rose-400" />
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <TheoryText text={pick(question.prompt, language)} />
                  {!right && chosenText && (
                    <span className="text-rose-300">
                      {t("exams.yourAnswer")}
                      <TheoryText text={pick(chosenText, language)} inline />
                    </span>
                  )}
                  {answerText && (
                    <span className="text-emerald-300">
                      {t("exams.rightAnswer")}
                      <TheoryText text={pick(answerText, language)} inline />
                    </span>
                  )}
                  {!right && (
                    <span className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                      <QuestionLinks question={question} />
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </article>
  );
}
