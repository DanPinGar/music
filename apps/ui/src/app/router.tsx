import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
} from "@tanstack/react-router";
import type { HarmonySearch } from "@/features/harmony/harmony-page";
import type { HistorySearch } from "@/features/history/history-page";
import { AppShell } from "./app-shell";

const loadLibrary = () => import("@/features/library/library-page");
const loadPlayer = () => import("@/features/player/player-page");
const loadVideoPlayer = () => import("@/features/player/video-player-page");
const loadHarmony = () => import("@/features/harmony/harmony-page");
const loadTheory = () => import("@/features/theory/theory-page");
const loadExams = () => import("@/features/exams/exam-page");
const loadGlossary = () => import("@/features/glossary/glossary-page");
const loadHistory = () => import("@/features/history/history-page");

const rootRoute = createRootRoute({ component: AppShell });

const libraryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: lazyRouteComponent(loadLibrary, "LibraryPage"),
});

const playerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/player",
  component: lazyRouteComponent(loadPlayer, "PlayerPage"),
});

const videoRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/videos/$videoId",
  validateSearch: (search: Record<string, unknown>): { bar?: number } => {
    const bar = count(search.bar);
    return bar !== undefined ? { bar } : {};
  },
  component: lazyRouteComponent(async () => {
    const { VideoPlayerPage } = await loadVideoPlayer();
    return {
      default: function VideoRoute() {
        const { videoId } = videoRoute.useParams();
        const { bar } = videoRoute.useSearch();
        // A new key per video resets the player instead of reusing the previous video's state.
        return <VideoPlayerPage key={videoId} videoId={videoId} initialBar={bar} />;
      },
    };
  }),
});

/** A whole number from the address, or nothing. */
function count(value: unknown): number | undefined {
  const number = typeof value === "string" ? Number(value) : value;
  return typeof number === "number" && Number.isInteger(number) && number >= 0 ? number : undefined;
}

/** The analysis tab's address: which view, and a bar of a section to show. */
function harmonySearch(search: Record<string, unknown>): HarmonySearch {
  const view = search.view === "scales" || search.view === "harmony" ? search.view : undefined;
  const section = count(search.section);
  const bar = count(search.bar);
  return {
    ...(view && { view }),
    ...(section !== undefined && bar !== undefined && { section, bar }),
  };
}

const harmonyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/harmony",
  validateSearch: harmonySearch,
  component: lazyRouteComponent(async () => {
    const { HarmonyPage } = await loadHarmony();
    return {
      default: function HarmonyRoute() {
        return <HarmonyPage search={harmonyRoute.useSearch()} />;
      },
    };
  }),
});

const songHarmonyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/harmony/$videoId",
  validateSearch: harmonySearch,
  component: lazyRouteComponent(async () => {
    const { HarmonyPage } = await loadHarmony();
    return {
      default: function SongHarmonyRoute() {
        const { videoId } = songHarmonyRoute.useParams();
        return <HarmonyPage videoId={videoId} search={songHarmonyRoute.useSearch()} />;
      },
    };
  }),
});

const theoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/theory",
  component: lazyRouteComponent(async () => {
    const { TheoryPage } = await loadTheory();
    return {
      default: function TheoryRoute() {
        return <TheoryPage />;
      },
    };
  }),
});

const theorySectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/theory/$section",
  validateSearch: (search: Record<string, unknown>): { topic?: string } =>
    typeof search.topic === "string" ? { topic: search.topic } : {},
  component: lazyRouteComponent(async () => {
    const { TheoryPage } = await loadTheory();
    return {
      default: function TheorySectionRoute() {
        const { section } = theorySectionRoute.useParams();
        const { topic } = theorySectionRoute.useSearch();
        return <TheoryPage sectionId={section} topicId={topic} />;
      },
    };
  }),
});

const examsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/exams",
  component: lazyRouteComponent(loadExams, "ExamPage"),
});

const glossaryRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/glossary",
  validateSearch: (search: Record<string, unknown>): { term?: string } =>
    typeof search.term === "string" ? { term: search.term } : {},
  component: lazyRouteComponent(async () => {
    const { GlossaryPage } = await loadGlossary();
    return {
      default: function GlossaryRoute() {
        const { term } = glossaryRoute.useSearch();
        return <GlossaryPage termId={term} />;
      },
    };
  }),
});

function historySearch(search: Record<string, unknown>): HistorySearch {
  return {
    ...(typeof search.style === "string" && { style: search.style }),
    ...(typeof search.musician === "string" && { musician: search.musician }),
  };
}

const historyRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/history",
  validateSearch: historySearch,
  component: lazyRouteComponent(async () => {
    const { HistoryPage } = await loadHistory();
    return {
      default: function HistoryRoute() {
        const { style, musician } = historyRoute.useSearch();
        return <HistoryPage styleId={style} musicianId={musician} />;
      },
    };
  }),
});

const historyPeriodRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/history/$period",
  validateSearch: historySearch,
  component: lazyRouteComponent(async () => {
    const { HistoryPage } = await loadHistory();
    return {
      default: function HistoryPeriodRoute() {
        const { period } = historyPeriodRoute.useParams();
        const { style, musician } = historyPeriodRoute.useSearch();
        return <HistoryPage periodId={period} styleId={style} musicianId={musician} />;
      },
    };
  }),
});

export const router = createRouter({
  routeTree: rootRoute.addChildren([
    libraryRoute,
    playerRoute,
    videoRoute,
    harmonyRoute,
    songHarmonyRoute,
    theoryRoute,
    theorySectionRoute,
    examsRoute,
    glossaryRoute,
    historyRoute,
    historyPeriodRoute,
  ]),
  // Hash URLs survive reloads inside the webview, which serves a single index.html.
  history: createHashHistory(),
  defaultPreload: "intent",
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
