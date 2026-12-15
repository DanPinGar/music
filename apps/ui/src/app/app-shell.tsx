import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  BookAIcon,
  BookOpenIcon,
  DownloadIcon,
  FileVideoIcon,
  GraduationCapIcon,
  KeyboardIcon,
  LandmarkIcon,
  LanguagesIcon,
  LibraryIcon,
  ListMusicIcon,
  MoonIcon,
  PlayCircleIcon,
  SearchIcon,
  SunIcon,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useStore } from "zustand";
import { usePlatform } from "@/api/api-context";
import { useSystemInfo } from "@/api/use-system-info";
import { CommandPalette } from "@/commands/command-palette";
import { useCommandRegistry, useCommands, useGlobalShortcuts } from "@/commands/commands-context";
import type { Command } from "@/commands/registry";
import { Shortcut } from "@/commands/shortcut";
import { ShortcutsDialog } from "@/commands/shortcuts-dialog";
import { useMidiInput } from "@/commands/use-midi-input";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DownloadDialog } from "@/features/library/download-dialog";
import { useImportVideos } from "@/features/library/use-import-videos";
import { layoutStore } from "@/features/player/layout";
import { ToolsDialog } from "@/features/tools/tools-dialog";
import { ToolsStatus } from "@/features/tools/tools-status";
import { useUpdates } from "@/features/updates/use-updates";
import { currentLanguage, setLanguage } from "@/i18n";
import { buildIssueUrl } from "@/lib/support";
import { themeStore, toggleTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { AboutDialog } from "./about-dialog";
import { AppName } from "./core-status";

const GuideDialog = lazy(() =>
  import("./guide-dialog").then((module) => ({ default: module.GuideDialog })),
);
const UpdateDialog = lazy(() =>
  import("@/features/updates/update-dialog").then((module) => ({ default: module.UpdateDialog })),
);

const NAV_LINK =
  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground transition-all hover:bg-accent/55 hover:text-foreground [&_svg]:size-3.5 [&_svg]:opacity-75";
const NAV_LINK_ACTIVE =
  "bg-primary/14 text-primary ring-1 ring-primary/25 hover:bg-primary/18 hover:text-primary [&_svg]:opacity-100";

/** Window layout: the app bar over the current screen. Owns app-wide commands. */
export function AppShell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const registry = useCommandRegistry();
  const platform = usePlatform();
  const system = useSystemInfo();
  const { importFiles, pickAndImport } = useImportVideos();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [exportingDiagnostics, setExportingDiagnostics] = useState(false);
  const [dragging, setDragging] = useState(false);
  const theme = useStore(themeStore);
  const updates = useUpdates();
  const { checkForUpdates } = updates;

  const exportDiagnostics = useCallback(() => {
    if (platform.kind !== "desktop") {
      toast.info(t("diagnostics.desktopOnly"));
      return;
    }
    setExportingDiagnostics(true);
    void platform
      .exportDiagnostics()
      .then((result) => {
        if (result) {
          toast.success(t("diagnostics.exported", { path: result.fileName }));
        }
      })
      .catch(() => {
        toast.error(t("diagnostics.exportFailed"));
      })
      .finally(() => setExportingDiagnostics(false));
  }, [platform, t]);

  const reportIssue = useCallback(() => {
    const url = buildIssueUrl({ version: system.data?.version });
    void platform.openExternalUrl(url).catch(() => {
      toast.error(t("diagnostics.reportFailed"));
    });
  }, [platform, system.data?.version, t]);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const inPlayer = pathname === "/player" || pathname.startsWith("/videos/");
  const inHarmony = pathname === "/harmony" || pathname.startsWith("/harmony/");
  const inTheory = pathname === "/theory" || pathname.startsWith("/theory/");
  const inHistory = pathname === "/history" || pathname.startsWith("/history/");
  // In the player, the bars can be hidden to give the video more room.
  const bars = useStore(layoutStore, (state) => state.shown);
  const appBar = !inPlayer || bars.appBar;

  // Videos dropped anywhere on the window are imported.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void platform
      .watchFileDrops({
        over: () => setDragging(true),
        leave: () => setDragging(false),
        drop: (paths) => {
          setDragging(false);
          void importFiles(paths);
        },
      })
      .then((unwatch) => {
        if (cancelled) unwatch();
        else stop = unwatch;
      })
      .catch((error: unknown) => {
        console.warn("Could not watch file drops:", error);
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [platform, importFiles]);

  useGlobalShortcuts();
  useMidiInput();
  const commands = useMemo<Command[]>(
    () => [
      {
        id: "library.import",
        title: "commands.importVideo",
        group: "general",
        keys: ["Ctrl+O"],
        run: () => void pickAndImport(),
      },
      {
        id: "library.download",
        title: "commands.downloadVideo",
        group: "general",
        keys: ["Ctrl+D"],
        run: () => setDownloadOpen(true),
      },
      {
        id: "palette.open",
        title: "commands.openPalette",
        group: "general",
        keys: ["Ctrl+K"],
        hiddenInPalette: true,
        run: () => setPaletteOpen(true),
      },
      {
        id: "shortcuts.show",
        title: "commands.showShortcuts",
        group: "general",
        keys: ["?"],
        run: () => setShortcutsOpen(true),
      },
      {
        id: "tools.show",
        title: "commands.showTools",
        group: "general",
        run: () => setToolsOpen(true),
      },
      {
        id: "app.about",
        title: "commands.showAbout",
        group: "general",
        run: () => setAboutOpen(true),
      },
      {
        id: "help.guide",
        title: "commands.openGuide",
        group: "general",
        keys: ["F1"],
        run: () => setGuideOpen(true),
      },
      {
        id: "updates.check",
        title: "commands.checkUpdates",
        group: "general",
        run: () => void checkForUpdates({ manual: true }),
      },
      {
        id: "diagnostics.export",
        title: "commands.exportDiagnostics",
        group: "general",
        run: exportDiagnostics,
      },
      {
        id: "support.reportIssue",
        title: "commands.reportIssue",
        group: "general",
        run: reportIssue,
      },
      {
        id: "language.toggle",
        title: "commands.toggleLanguage",
        group: "general",
        run: () => setLanguage(currentLanguage() === "es" ? "en" : "es"),
      },
      {
        id: "theme.toggle",
        title: "commands.toggleTheme",
        group: "general",
        run: () => void toggleTheme(),
      },
      {
        id: "nav.library",
        title: "commands.goToLibrary",
        group: "navigation",
        keys: ["Ctrl+1"],
        run: () => void navigate({ to: "/" }),
      },
      {
        id: "nav.player",
        title: "commands.goToPlayer",
        group: "navigation",
        keys: ["Ctrl+2"],
        run: () => void navigate({ to: "/player" }),
      },
      {
        id: "nav.harmony",
        title: "commands.goToHarmony",
        group: "navigation",
        keys: ["Ctrl+3"],
        run: () => void navigate({ to: "/harmony" }),
      },
      {
        id: "nav.theory",
        title: "commands.goToTheory",
        group: "navigation",
        keys: ["Ctrl+4"],
        run: () => void navigate({ to: "/theory" }),
      },
      {
        id: "nav.exams",
        title: "commands.goToExams",
        group: "navigation",
        keys: ["Ctrl+5"],
        run: () => void navigate({ to: "/exams" }),
      },
      {
        id: "nav.glossary",
        title: "commands.goToGlossary",
        group: "navigation",
        keys: ["Ctrl+6"],
        run: () => void navigate({ to: "/glossary" }),
      },
      {
        id: "nav.history",
        title: "commands.goToHistory",
        group: "navigation",
        keys: ["Ctrl+7"],
        run: () => void navigate({ to: "/history" }),
      },
    ],
    [checkForUpdates, exportDiagnostics, navigate, pickAndImport, reportIssue],
  );
  useCommands(commands);

  return (
    <div className="flex h-svh flex-col">
      <header
        className={cn(
          "flex h-12 shrink-0 items-center gap-3 border-b border-sidebar-border bg-sidebar/90 px-3.5 backdrop-blur-md",
          !appBar && "hidden",
        )}
        data-testid="app-bar"
      >
        <AppName onOpenAbout={() => setAboutOpen(true)} />
        <div className="h-4 w-px bg-border/80" aria-hidden="true" />
        <nav className="flex items-center gap-0.5">
          <Link
            to="/"
            className={NAV_LINK}
            activeProps={{ className: NAV_LINK_ACTIVE }}
            activeOptions={{ exact: true }}
          >
            <LibraryIcon />
            {t("nav.library")}
          </Link>
          <Link
            to="/player"
            className={cn(NAV_LINK, inPlayer && NAV_LINK_ACTIVE)}
            aria-current={inPlayer ? "page" : undefined}
          >
            <PlayCircleIcon />
            {t("nav.player")}
          </Link>
          <Link
            to="/harmony"
            className={cn(NAV_LINK, inHarmony && NAV_LINK_ACTIVE)}
            aria-current={inHarmony ? "page" : undefined}
            data-testid="nav-harmony"
          >
            <ListMusicIcon />
            {t("nav.harmony")}
          </Link>
          <Link
            to="/theory"
            className={cn(NAV_LINK, inTheory && NAV_LINK_ACTIVE)}
            aria-current={inTheory ? "page" : undefined}
            data-testid="nav-theory"
          >
            <BookOpenIcon />
            {t("nav.theory")}
          </Link>
          <Link
            to="/exams"
            className={NAV_LINK}
            activeProps={{ className: NAV_LINK_ACTIVE }}
            data-testid="nav-exams"
          >
            <GraduationCapIcon />
            {t("nav.exams")}
          </Link>
          <Link
            to="/glossary"
            className={NAV_LINK}
            activeProps={{ className: NAV_LINK_ACTIVE }}
            data-testid="nav-glossary"
          >
            <BookAIcon />
            {t("nav.glossary")}
          </Link>
          <Link
            to="/history"
            className={cn(NAV_LINK, inHistory && NAV_LINK_ACTIVE)}
            aria-current={inHistory ? "page" : undefined}
            data-testid="nav-history"
          >
            <LandmarkIcon />
            {t("nav.history")}
          </Link>
        </nav>
        <div className="ml-auto flex items-center gap-1">
          {updates.available && (
            <Button
              variant="secondary"
              size="sm"
              className="mr-1 gap-1.5 border border-primary/25 bg-primary/12 text-xs text-primary hover:bg-primary/20"
              onClick={() => updates.setDialogOpen(true)}
              data-testid="update-available-button"
            >
              <DownloadIcon className="size-3.5" />
              {t("updates.badge", { version: updates.available.version })}
            </Button>
          )}
          <div className="mr-1 text-xs text-muted-foreground">
            <ToolsStatus />
          </div>
          <Button
            variant="outline"
            size="sm"
            className="gap-2 border-border/80 bg-background/50 text-muted-foreground hover:bg-background/80 hover:text-foreground"
            onClick={() => registry.execute("palette.open")}
          >
            <SearchIcon />
            <span className="hidden xl:inline">{t("palette.open")}</span>
            <Shortcut binding="Ctrl+K" />
          </Button>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t(theme === "dark" ? "theme.toLight" : "theme.toDark")}
                  onClick={() => registry.execute("theme.toggle")}
                  data-testid="theme-toggle"
                />
              }
            >
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </TooltipTrigger>
            <TooltipContent>
              {t(theme === "dark" ? "theme.toLight" : "theme.toDark")}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("commands.showShortcuts")}
                  onClick={() => registry.execute("shortcuts.show")}
                />
              }
            >
              <KeyboardIcon />
            </TooltipTrigger>
            <TooltipContent>{t("commands.showShortcuts")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t("language.label")}
                  onClick={() => registry.execute("language.toggle")}
                />
              }
            >
              <LanguagesIcon />
              {t("language.other")}
            </TooltipTrigger>
            <TooltipContent>{t("commands.toggleLanguage")}</TooltipContent>
          </Tooltip>
        </div>
      </header>

      <main className="relative min-h-0 flex-1 overflow-y-auto">
        <Suspense
          fallback={<p className="p-6 text-sm text-muted-foreground">{t("common.loading")}</p>}
        >
          <Outlet />
        </Suspense>
        {dragging && (
          <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-primary/60 bg-background/80 text-lg font-medium backdrop-blur-sm">
            <FileVideoIcon className="size-10 text-primary" />
            {t("library.dropHere")}
          </div>
        )}
      </main>

      {paletteOpen && <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />}
      {shortcutsOpen && <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />}
      {downloadOpen && <DownloadDialog open={downloadOpen} onOpenChange={setDownloadOpen} />}
      {toolsOpen && <ToolsDialog open={toolsOpen} onOpenChange={setToolsOpen} />}
      {aboutOpen && (
        <AboutDialog
          open={aboutOpen}
          onOpenChange={setAboutOpen}
          onOpenGuide={() => {
            setAboutOpen(false);
            setGuideOpen(true);
          }}
          onCheckUpdates={
            platform.kind === "desktop" ? () => void checkForUpdates({ manual: true }) : undefined
          }
          checkingUpdates={updates.checking}
          onExportDiagnostics={platform.kind === "desktop" ? exportDiagnostics : undefined}
          exportingDiagnostics={exportingDiagnostics}
          onReportIssue={reportIssue}
        />
      )}
      {guideOpen && (
        <Suspense fallback={null}>
          <GuideDialog open={guideOpen} onOpenChange={setGuideOpen} />
        </Suspense>
      )}
      {updates.dialogOpen && (
        <Suspense fallback={null}>
          <UpdateDialog
            open={updates.dialogOpen}
            onOpenChange={updates.setDialogOpen}
            update={updates.available}
            installing={updates.installing}
            progress={updates.progress}
            installed={updates.installed}
            error={updates.error}
            onInstall={() => void updates.installUpdate()}
            onRestart={updates.restartToUpdate}
          />
        </Suspense>
      )}
    </div>
  );
}
