import { expectData, mediaUrl, notesMidiUrl, type Video } from "@segno/api-client";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  FileMusicIcon,
  KeyboardMusicIcon,
  ListIcon,
  Maximize2Icon,
  MessageSquareTextIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useStore } from "zustand";
import { useApi, useApiConfig } from "@/api/api-context";
import { useSystemInfo } from "@/api/use-system-info";
import { useCommandRegistry, useCommands } from "@/commands/commands-context";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { videoName } from "@/features/library/library-filters";
import { PreparationStatus } from "@/features/library/preparation-status";
import {
  SheetMusicDialog,
  SheetMusicFrame,
  SheetMusicSource,
} from "@/features/library/sheet-music";
import { SongKey } from "@/features/library/song-key";
import { useLibraryActions } from "@/features/library/use-library-actions";
import { cn } from "@/lib/utils";
import { detectedGrid, pendingSections, sectionMarker, suggestionKey } from "./analysis";
import { type AnalysisUi, analysisCommands } from "./analysis-commands";
import { AnalysisStatus } from "./analysis-status";
import { noteOnsets } from "./attacks";
import { audioCommands } from "./audio/audio-commands";
import { MidiPlayer } from "./audio/midi-player";
import { Mixer } from "./audio/mixer";
import { barTime } from "./beat-grid";
import {
  type ChordPoint,
  chordAt,
  chordPoints,
  nextChordTime,
  previousChordTime,
} from "./chord-nav";
import type { CommentDraft } from "./comments-panel";
import { GoToDialog } from "./go-to-dialog";
import { forgetLastVideo, rememberLastVideo } from "./last-video";
import { layoutStore } from "./layout";
import { layoutCommands } from "./layout-commands";
import type { SectionSuggestions } from "./markers-panel";
import { type NoteEditorUi, noteEditorCommands } from "./piano-roll/note-editor-commands";
import { PianoRoll } from "./piano-roll/piano-roll";
import { loadPianoRoll, savePianoRoll } from "./piano-roll/preference";
import { useNoteEditor } from "./piano-roll/use-note-editor";
import { type PlayerUi, playerCommands } from "./player-commands";
import { PlayerControls } from "./player-controls";
import { PlayerRuntime } from "./player-runtime";
import { createSession } from "./session";
import { type StudyUi, studyCommands } from "./study-commands";
import { type PanelTab, StudyPanel } from "./study-panel";
import { Timeline } from "./timeline/timeline";
import { TimelineController } from "./timeline/timeline-controller";
import { type TranscriptionUi, transcriptionCommands } from "./transcription-commands";
import { TranscriptionStatus } from "./transcription-status";
import {
  isAnalyzing,
  markHandled,
  useAnalysis,
  useAnalyze,
  useDismissedSections,
  wasHandled,
} from "./use-analysis";
import { useComments } from "./use-comments";
import { type MarkerActions, useMarkers } from "./use-markers";
import { useAttacks, useWaveform } from "./use-navigation-data";
import { useSeamlessSource } from "./use-seamless-source";
import { isTranscribing, useNotes, usePedals, useTranscription } from "./use-transcription";
import { useVideoState } from "./use-video-state";
import { ViewMenu } from "./view-menu";

const PANEL_KEY = "segno.player.panel";
const SHEET_MUSIC_KEY = "segno.player.sheetMusic";

/** The study player for one video: loads it, then hands over to the player itself. */
export function VideoPlayerPage({ videoId, initialBar }: { videoId: string; initialBar?: number }) {
  const { t } = useTranslation();
  const api = useApi();
  const video = useQuery({
    queryKey: ["videos", videoId],
    queryFn: async () =>
      expectData(await api.GET("/videos/{id}", { params: { path: { id: videoId } } })),
    // Follow the preparation (when the seek proxy is ready the player switches to it), the
    // transcription (its notes appear when it ends) and the analysis (its grid and sections).
    refetchInterval: (query) => {
      const data = query.state.data;
      return data && (data.preparation || isTranscribing(data) || isAnalyzing(data))
        ? 1_000
        : false;
    },
  });
  const library = useSystemInfo().data?.library_id;

  useEffect(() => {
    if (!library) return;
    if (video.isSuccess) rememberLastVideo(library, videoId);
    if (video.isError) forgetLastVideo(library);
  }, [library, video.isSuccess, video.isError, videoId]);

  if (video.isPending) {
    return <p className="p-6 text-sm text-muted-foreground">{t("common.loading")}</p>;
  }
  if (video.isError) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("player.notFound")}</CardTitle>
            <CardDescription>{video.error.message}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" render={<Link to="/" />}>
              {t("commands.goToLibrary")}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }
  return <StudyPlayer video={video.data} initialBar={initialBar} />;
}

function StudyPlayer({ video, initialBar }: { video: Video; initialBar?: number }) {
  const { t } = useTranslation();
  const api = useApi();
  const config = useApiConfig();
  const registry = useCommandRegistry();
  const videoRef = useRef<HTMLVideoElement>(null);
  // The query parameter only makes the URL change when the API starts serving the proxy.
  const media = useSeamlessSource(
    videoRef,
    `${mediaUrl(config, video.id)}${video.seek_proxy ? "&copy=seek-proxy" : ""}`,
  );

  // One of each per video: the page is keyed by the video id.
  const mixer = useMemo(() => new Mixer(), []);
  const timeline = useMemo(() => new TimelineController(() => videoRef.current), []);
  const runtime = useMemo(
    () =>
      new PlayerRuntime(() => videoRef.current, createSession(), {
        isScrubbing: () => timeline.isScrubbing(),
        countInVolume: () => mixer.getState().metronome.volume,
      }),
    [timeline, mixer],
  );
  const { session } = runtime;
  const waveform = useWaveform(video);
  const attacks = useAttacks(video);
  const markers = useMarkers(video.id);
  const markersRef = useRef<MarkerActions>(markers);
  markersRef.current = markers;
  const comments = useComments(video.id);
  const engineReady = Boolean(useSystemInfo().data?.engine_version);
  const notes = useNotes(video);
  const pedals = usePedals(video);
  const pedalsRef = useRef(pedals);
  pedalsRef.current = pedals;
  const transcription = useTranscription(video);
  const analysis = useAnalysis(video);
  const analyze = useAnalyze(video);
  const harmony = useQuery({
    queryKey: ["harmony", video.id],
    enabled: video.has_harmony,
    queryFn: async () => {
      const result = await api.GET("/videos/{id}/harmony", {
        params: { path: { id: video.id } },
      });
      if (result.response.status === 404) return null;
      return expectData(result);
    },
  });
  const grid = useStore(session, (state) => state.grid);
  const restored = useStore(session, (state) => state.restored);
  const chords = useMemo(() => chordPoints(harmony.data ?? null, grid), [harmony.data, grid]);
  const chordsRef = useRef<readonly ChordPoint[]>(chords);
  chordsRef.current = chords;
  const jumpedToInitialBar = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (initialBar === undefined || !restored || !grid) return;
    if (jumpedToInitialBar.current === initialBar) return;
    jumpedToInitialBar.current = initialBar;
    runtime.seek(barTime(grid, initialBar, 1));
  }, [initialBar, restored, grid, runtime]);
  const { dismissed, dismiss } = useDismissedSections(video.id, analysis?.job_id ?? null);
  const pending = useMemo(
    () => pendingSections(analysis?.sections ?? [], markers.items, dismissed),
    [analysis, markers.items, dismissed],
  );
  const [pianoRollOpen, setPianoRollOpen] = useState(loadPianoRoll);
  const noteEditor = useNoteEditor(video, notes);
  const { editor } = noteEditor;
  const saveNotes = useRef(noteEditor.save);
  saveNotes.current = noteEditor.save;
  // The piano plays the notes as edited, unsaved changes included.
  const midi = useMemo(
    () =>
      new MidiPlayer(
        () => videoRef.current,
        () => editor.getState().notes,
        () => runtime.session.getState().grid,
        mixer,
        () => pedalsRef.current,
        () => timeline.isScrubbing(),
      ),
    [editor, runtime, mixer, timeline],
  );
  const latest = useRef({ video, notes, engineReady, pianoRollOpen, analysis, pending });
  latest.current = { video, notes, engineReady, pianoRollOpen, analysis, pending };
  const [goToOpen, setGoToOpen] = useState(false);
  const [panel, setPanel] = useState(loadPanel);
  const [sheetMusicOpen, setSheetMusicOpen] = useState(loadSheetMusicOpen);
  const [sheetMusicLarge, setSheetMusicLarge] = useState(false);
  const showSheetMusic = sheetMusicOpen && video.has_sheet_music;
  const bars = useStore(layoutStore, (state) => state.shown);
  const [draft, setDraft] = useState<CommentDraft | null>(null);
  const togglePanel = (tab: PanelTab) =>
    setPanel((current) =>
      current.open && current.tab === tab ? { ...current, open: false } : { open: true, tab },
    );

  const fps = video.fps ?? 30;
  const duration = (video.duration_ms ?? 0) / 1000;
  useEffect(() => runtime.setMedia(duration, fps), [runtime, duration, fps]);
  // Once there are notes, they are the attacks to step through and snap taps to (as edited):
  // more precise than those found in the sound.
  useEffect(() => {
    let shown: readonly unknown[] | null = null;
    const update = () => {
      const { notes } = editor.getState();
      if (notes === shown) return;
      shown = notes;
      runtime.setAttacks(notes.length > 0 ? noteOnsets(notes) : (attacks?.times ?? null));
    };
    update();
    return editor.subscribe(update);
  }, [editor, runtime, attacks]);
  useEffect(() => {
    runtime.setMarkers(markers.items);
    timeline.setMarkers(markers.items);
    // A marker deleted is no longer selected, renamed or the song start.
    const { selectedMarker, renaming, songStart } = session.getState();
    const exists = (id: string | null | undefined) =>
      !id || markers.items.some((item) => item.id === id);
    if (!exists(selectedMarker)) session.setState({ selectedMarker: null });
    if (!exists(renaming?.id)) session.setState({ renaming: null });
    if (markers.loaded && !exists(songStart)) session.setState({ songStart: null });
  }, [runtime, timeline, markers.items, markers.loaded, session]);
  useEffect(() => timeline.setComments(comments.items), [timeline, comments.items]);
  useEffect(() => runtime.start(), [runtime]);
  useEffect(() => {
    const initial = session.getState();
    timeline.setGrid(initial.grid);
    timeline.setLoop(initial.loop);
    timeline.setTrim(initial.trim);
    timeline.setSelected(initial.selectedMarker);
    timeline.setSongStart(initial.songStart);
    timeline.setLaunch(initial.launch);
    return session.subscribe((state, previous) => {
      if (state.grid !== previous.grid) timeline.setGrid(state.grid);
      if (state.loop !== previous.loop) timeline.setLoop(state.loop);
      if (state.trim !== previous.trim) timeline.setTrim(state.trim);
      if (state.selectedMarker !== previous.selectedMarker) {
        timeline.setSelected(state.selectedMarker);
      }
      if (state.songStart !== previous.songStart) timeline.setSongStart(state.songStart);
      if (state.launch !== previous.launch) timeline.setLaunch(state.launch);
    });
  }, [session, timeline]);
  useVideoState(video.id, runtime, timeline);
  useEffect(() => midi.start(), [midi]);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_KEY, JSON.stringify(panel));
    } catch {
      // Storage unavailable: the panel opens closed next time.
    }
  }, [panel]);
  useEffect(() => {
    try {
      localStorage.setItem(SHEET_MUSIC_KEY, sheetMusicOpen ? "open" : "closed");
    } catch {
      // Storage unavailable: the sheet music opens closed next time.
    }
  }, [sheetMusicOpen]);
  useEffect(() => savePianoRoll(pianoRollOpen), [pianoRollOpen]);
  // Editing shows the piano roll; hiding it stops editing.
  useEffect(
    () =>
      editor.subscribe(() => {
        if (editor.getState().editing) setPianoRollOpen(true);
      }),
    [editor],
  );
  useEffect(() => {
    if (!pianoRollOpen) editor.setEditing(false);
  }, [editor, pianoRollOpen]);

  // A new analysis's grid is used at once when the video has none; otherwise it is offered.
  useEffect(() => {
    const job = analysis?.job_id;
    if (!analysis || !job) return;
    const offer = () => {
      if (!session.getState().restored || wasHandled(video.id, job)) return;
      markHandled(video.id, job);
      const grid = detectedGrid(analysis);
      const count = analysis.sections.length;
      const sections = count > 1 ? t("analysis.sectionsFound", { count }) : undefined;
      const showSections =
        count > 1
          ? {
              label: t("analysis.showSections"),
              onClick: () => setPanel({ open: true, tab: "markers" }),
            }
          : undefined;
      if (session.getState().grid === null) {
        session.setState({ grid });
        toast.success(t("analysis.applied"), { description: sections, action: showSections });
      } else {
        toast(t("analysis.ready"), {
          description: [t("analysis.keptGrid"), sections].filter(Boolean).join(" "),
          action: {
            label: t("analysis.replaceGrid"),
            onClick: () => session.setState({ grid }),
          },
        });
      }
    };
    offer();
    return session.subscribe((state, previous) => {
      if (state.restored && !previous.restored) offer();
    });
  }, [analysis, session, video.id, t]);

  const suggestions = useMemo<SectionSuggestions>(
    () => ({
      pending,
      accept: (sections) => {
        for (const section of sections) markersRef.current.add(sectionMarker(section));
      },
      dismiss: (sections) => dismiss(sections.map(suggestionKey)),
    }),
    [pending, dismiss],
  );
  const suggestionsRef = useRef(suggestions);
  suggestionsRef.current = suggestions;

  const startAnalysis = analyze.start.mutate;
  const cancelAnalysis = analyze.cancel.mutate;
  const analysisUi = useMemo<AnalysisUi>(
    () => ({
      canAnalyze: () => {
        const { video, engineReady } = latest.current;
        return engineReady && video.status === "ready" && !isAnalyzing(video);
      },
      analyze: () =>
        startAnalysis(undefined, {
          onError: (error) =>
            toast.error(t("analysis.couldNotStart"), { description: error.message }),
        }),
      runningJob: () => {
        const { video } = latest.current;
        return isAnalyzing(video) ? (video.analysis?.id ?? null) : null;
      },
      cancel: (job) => cancelAnalysis(job),
      hasDetectedGrid: () => latest.current.analysis !== null,
      applyDetectedGrid: () => {
        const { analysis } = latest.current;
        if (!analysis) return;
        session.setState({ grid: detectedGrid(analysis) });
        toast(t("analysis.applied"));
      },
      pendingSections: () => latest.current.pending.length,
      acceptSuggestedSections: () => suggestionsRef.current.accept(latest.current.pending),
    }),
    [t, session, startAnalysis, cancelAnalysis],
  );

  const startTranscription = transcription.start.mutate;
  const cancelTranscription = transcription.cancel.mutate;
  const { importNotesFile } = useLibraryActions();
  const transcriptionUi = useMemo<TranscriptionUi>(
    () => ({
      canTranscribe: () => {
        const { video, engineReady } = latest.current;
        return engineReady && video.status === "ready" && !isTranscribing(video);
      },
      transcribe: () =>
        startTranscription(undefined, {
          onError: (error) => toast.error(t("notes.couldNotStart"), { description: error.message }),
        }),
      runningJob: () => {
        const { video } = latest.current;
        return isTranscribing(video) ? (video.transcription?.id ?? null) : null;
      },
      cancel: (job) => cancelTranscription(job),
      hasNotes: () => latest.current.notes !== null,
      togglePianoRoll: () => setPianoRollOpen((open) => !open),
      exportMidi: () => {
        const link = document.createElement("a");
        link.href = notesMidiUrl(config, latest.current.video.id);
        link.download = "";
        link.click();
      },
      importNotesFile: () => {
        void importNotesFile(latest.current.video);
      },
    }),
    [t, config, startTranscription, cancelTranscription, importNotesFile],
  );

  const ui = useMemo<PlayerUi & StudyUi>(
    () => ({
      openGoTo: () => setGoToOpen(true),
      announceScrubAudio: (enabled) =>
        toast(t(enabled ? "player.scrubAudioOn" : "player.scrubAudioOff"), { id: "scrub-audio" }),
      toggleMarkersPanel: () =>
        setPanel((current) =>
          current.open && current.tab === "markers"
            ? { ...current, open: false }
            : { open: true, tab: "markers" },
        ),
      showComments: () => setPanel({ open: true, tab: "comments" }),
      addComment: () => {
        setPanel({ open: true, tab: "comments" });
        setDraft({ id: null, start: runtime.time(), end: null, body: "" });
      },
      addMarker: (kind, start, end, color) =>
        markersRef.current.add({
          kind,
          start_ms: Math.round(start * 1000),
          end_ms: end === undefined ? null : Math.round(end * 1000),
          label: "",
          color: color ?? null,
        }),
      removeMarker: (id) => {
        markersRef.current.remove(id);
        const { selectedMarker, songStart } = session.getState();
        if (selectedMarker === id) session.setState({ selectedMarker: null });
        if (songStart === id) session.setState({ songStart: null });
      },
      renameMarker: (id) => {
        // In place on the timeline, as in Ableton Live; in the panel while the timeline is hidden.
        const onTimeline = layoutStore.getState().shown.timeline && timeline.xOf(0) !== null;
        if (!onTimeline) setPanel({ open: true, tab: "markers" });
        session.setState({
          selectedMarker: id,
          renaming: { id, where: onTimeline ? "timeline" : "panel" },
        });
      },
      notesSelected: () => {
        const { editing, selection } = editor.getState();
        return editing && selection.size > 0;
      },
      explain: (message) => toast(t(`loop.${message}`)),
      announce: (message) => toast(t(message), { id: "quantize" }),
    }),
    [t, runtime, session, timeline, editor],
  );
  const relabel = (id: string, label: string) => {
    const item = markersRef.current.items.find((marker) => marker.id === id);
    if (!item) return;
    markersRef.current.change(id, {
      start_ms: Math.round(item.start * 1000),
      end_ms: item.end === null ? null : Math.round(item.end * 1000),
      label,
      color: item.color,
    });
  };
  useEffect(() => {
    timeline.setHandlers({
      onLoopChange: (loop) => session.setState({ loop, repetitions: 0 }),
      onMarkerMove: (id, start, end) => {
        const item = markersRef.current.items.find((marker) => marker.id === id);
        if (!item) return;
        markersRef.current.change(id, {
          start_ms: Math.round(start * 1000),
          end_ms: end === null ? null : Math.round(end * 1000),
          label: item.label,
          color: item.color,
        });
      },
      onAddMarker: (time) => ui.addMarker("point", time),
      // As Ableton Live's locators: a click selects one and jumps there, on the beat or bar
      // while playing; a double click while paused plays from it.
      onMarkerClick: (id) => {
        const item = markersRef.current.items.find((marker) => marker.id === id);
        if (!item) return;
        session.setState({ selectedMarker: item.kind === "loop" ? null : id });
        runtime.launch(item.start, { preRoll: true });
      },
      onMarkerDoubleClick: (id) => {
        const item = markersRef.current.items.find((marker) => marker.id === id);
        if (item && !runtime.playing()) runtime.launch(item.start, { play: true, preRoll: true });
      },
      onLaunch: (time) => runtime.launch(time, { play: true }),
      onSeek: (time) => runtime.seek(time),
      onDeselect: () => {
        if (session.getState().selectedMarker) session.setState({ selectedMarker: null });
      },
    });
    return () => timeline.setHandlers(null);
  }, [timeline, session, ui, runtime]);

  const noteEditorUi = useMemo<NoteEditorUi>(
    () => ({
      editor,
      hasNotes: () => latest.current.notes !== null,
      toggleEditing: () => editor.setEditing(!editor.getState().editing),
      save: () => saveNotes.current(),
      time: () => runtime.time(),
      goTo: (note) => runtime.seek(note.onset),
    }),
    [editor, runtime],
  );

  const commands = useMemo(
    () => [
      ...playerCommands(runtime, ui),
      {
        id: "player.prevChord",
        title: "commands.prevChord" as const,
        group: "navigation" as const,
        keys: ["Alt+Shift+ArrowLeft"],
        enabled: () => runtime.video() !== null && chordsRef.current.length > 0,
        run: () => {
          const time = previousChordTime(chordsRef.current, runtime.time(), runtime.playing());
          if (time !== undefined) runtime.seek(time);
        },
      },
      {
        id: "player.nextChord",
        title: "commands.nextChord" as const,
        group: "navigation" as const,
        keys: ["Alt+Shift+ArrowRight"],
        enabled: () => runtime.video() !== null && chordsRef.current.length > 0,
        run: () => {
          const time = nextChordTime(chordsRef.current, runtime.time());
          if (time !== undefined) runtime.seek(time);
        },
      },
      ...studyCommands(runtime, ui),
      ...transcriptionCommands(transcriptionUi),
      ...analysisCommands(analysisUi),
      ...noteEditorCommands(noteEditorUi),
      ...layoutCommands(layoutStore),
      ...audioCommands({
        mixer: midi.mixer,
        hasNotes: () => latest.current.notes !== null,
        announce: (message) => toast(t(message), { id: "mixer" }),
      }),
    ],
    [runtime, ui, transcriptionUi, analysisUi, noteEditorUi, midi, t],
  );
  useCommands(commands);

  return (
    <div className="flex h-full flex-col">
      <div
        className={cn(
          "flex shrink-0 items-center gap-2.5 border-b border-sidebar-border bg-sidebar/80 px-4 py-2 backdrop-blur-sm",
          !bars.header && "hidden",
        )}
        data-testid="player-header"
      >
        <h1 className="truncate font-heading text-sm font-semibold tracking-tight">
          {videoName(video)}
        </h1>
        {video.width && video.height && (
          <span className="shrink-0 rounded-md border border-border/70 bg-background/50 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
            {video.width}×{video.height} · {Math.round(fps * 100) / 100} fps
          </span>
        )}
        <SongKey video={video} className="max-w-96 text-xs" />
        {chords.length > 0 && (
          <CurrentChordChip
            videoId={video.id}
            runtime={runtime}
            chords={chords}
            visible={bars.header}
          />
        )}
        <div className="flex-1" />
        <PreparationStatus video={video} className="w-64 shrink-0" />
        <AnalysisStatus
          video={video}
          engineReady={engineReady}
          onStart={analysisUi.analyze}
          onCancel={analysisUi.cancel}
          className="max-w-64 shrink-0"
        />
        <TranscriptionStatus
          video={video}
          engineReady={engineReady}
          onStart={transcriptionUi.transcribe}
          onCancel={transcriptionUi.cancel}
          className="max-w-80 shrink-0"
        />
        {/* Symbols only: the words are in their tooltips. */}
        {notes && (
          <Button
            variant="ghost"
            size="sm"
            className={cn("shrink-0", pianoRollOpen && "bg-primary/14 text-primary")}
            aria-pressed={pianoRollOpen}
            aria-label={t("notes.pianoRoll")}
            title={`${t("commands.togglePianoRoll")} · ${t("notes.count", { count: notes.notes.length })}`}
            onClick={(event) => {
              event.currentTarget.blur();
              setPianoRollOpen((open) => !open);
            }}
            data-testid="piano-roll-toggle"
          >
            <KeyboardMusicIcon />
            <span className="text-muted-foreground tabular-nums" data-testid="note-count">
              {notes.notes.length}
            </span>
          </Button>
        )}
        {video.has_sheet_music && (
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn("shrink-0", showSheetMusic && "bg-primary/14 text-primary")}
            aria-pressed={showSheetMusic}
            aria-label={t("sheetMusic.title")}
            title={t("sheetMusic.title")}
            onClick={(event) => {
              event.currentTarget.blur();
              setSheetMusicOpen((open) => !open);
            }}
            data-testid="sheet-music-toggle"
          >
            <FileMusicIcon />
          </Button>
        )}
        {(
          [
            ["markers", ListIcon, t("markers.title"), markers.items.length],
            ["comments", MessageSquareTextIcon, t("comments.title"), comments.items.length],
          ] as const
        ).map(([tab, Icon, label, count]) => {
          const active = panel.open && panel.tab === tab;
          return (
            <Button
              key={tab}
              variant="ghost"
              size="sm"
              className={cn("shrink-0", active && "bg-primary/14 text-primary")}
              aria-pressed={active}
              aria-label={label}
              title={label}
              onClick={(event) => {
                event.currentTarget.blur();
                togglePanel(tab);
              }}
              data-testid={`${tab}-toggle`}
            >
              <Icon />
              <span className="text-muted-foreground tabular-nums">{count}</span>
            </Button>
          );
        })}
        <ViewMenu store={layoutStore} />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="group/video relative min-h-0 flex-1 bg-black">
            {/* biome-ignore lint/a11y/useMediaCaption: piano videos carry no speech to caption. */}
            <video
              ref={videoRef}
              src={media.src}
              onLoadedMetadata={media.onLoadedMetadata}
              preload="auto"
              playsInline
              data-testid="player-video"
              className="absolute inset-0 size-full object-contain"
              onClick={() => registry.execute("player.togglePlay")}
            />
            {/* Without the header, its view menu shows over the video's corner on hover. */}
            {!bars.header && (
              <ViewMenu
                store={layoutStore}
                compact
                className="absolute top-2 right-2 opacity-0 transition-opacity group-hover/video:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
              />
            )}
          </div>
          {notes && pianoRollOpen && (
            <PianoRoll
              video={video}
              videoRef={videoRef}
              timeline={timeline}
              runtime={runtime}
              editor={editor}
              keys={notes.keys ?? null}
              pedals={pedals}
              saving={noteEditor.saving}
              onRestore={noteEditor.restore}
            />
          )}
          <Timeline
            video={video}
            videoRef={videoRef}
            mediaSrc={media.src}
            timeline={timeline}
            runtime={runtime}
            waveform={waveform}
            attacks={attacks}
            comments={comments.items}
            markers={markers.items}
            onAddLocator={(time) => ui.addMarker("point", time)}
            onRenameMarker={relabel}
            visible={bars.timeline}
            className={cn(!bars.timeline && "hidden")}
          />
          <PlayerControls
            videoRef={videoRef}
            timeline={timeline}
            runtime={runtime}
            markers={markers.items}
            midi={midi}
            hasNotes={notes !== null}
            visible={bars.transport}
            className={cn(!bars.transport && "hidden")}
          />
        </div>
        {showSheetMusic && (
          <aside
            className="flex w-[42%] max-w-3xl min-w-80 shrink-0 flex-col border-l border-sidebar-border bg-sidebar/85"
            data-testid="sheet-music-pane"
          >
            <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3">
              <FileMusicIcon className="size-4 shrink-0 text-muted-foreground" />
              <SheetMusicSource video={video} className="flex-1" />
              <Button
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label={t("sheetMusic.enlarge")}
                title={t("sheetMusic.enlarge")}
                onClick={() => setSheetMusicLarge(true)}
              >
                <Maximize2Icon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("sheetMusic.close")}
                title={t("sheetMusic.close")}
                onClick={() => setSheetMusicOpen(false)}
              >
                <XIcon />
              </Button>
            </div>
            {/* The large view shows the same score: one frame at a time. */}
            {!sheetMusicLarge && <SheetMusicFrame video={video} className="min-h-0 flex-1" />}
          </aside>
        )}
        {panel.open && (
          <StudyPanel
            tab={panel.tab}
            onTabChange={(tab) => setPanel({ open: true, tab })}
            onClose={() => setPanel((current) => ({ ...current, open: false }))}
            runtime={runtime}
            markers={markers}
            suggestions={suggestions}
            comments={comments}
            draft={draft}
            onDraftChange={setDraft}
          />
        )}
      </div>
      <SheetMusicDialog video={video} open={sheetMusicLarge} onOpenChange={setSheetMusicLarge} />
      <GoToDialog
        open={goToOpen}
        onOpenChange={setGoToOpen}
        runtime={runtime}
        markers={markers.items}
        comments={comments.items}
      />
    </div>
  );
}

/** Shows the harmonic analysis chord at the current beat-grid position; clicks open it in Analysis. */
function CurrentChordChip({
  videoId,
  runtime,
  chords,
  visible,
}: {
  videoId: string;
  runtime: PlayerRuntime;
  chords: readonly ChordPoint[];
  visible: boolean;
}) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<ChordPoint | null>(() => chordAt(chords, runtime.time()));

  useEffect(() => {
    if (!visible) return;
    const video = runtime.video();
    let frame = 0;
    const sync = () => {
      const next = chordAt(chords, runtime.time());
      setCurrent((prev) =>
        prev?.sectionIndex === next?.sectionIndex &&
        prev?.bar === next?.bar &&
        prev?.beat === next?.beat
          ? prev
          : next,
      );
    };
    const tick = () => {
      frame = 0;
      sync();
      if (video && !video.paused && !video.ended) {
        frame = requestAnimationFrame(tick);
      }
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(tick);
    };
    sync();
    if (!video) return;
    const events = ["play", "playing", "pause", "seeking", "seeked", "loadedmetadata", "ended"];
    for (const type of events) video.addEventListener(type, schedule);
    if (!video.paused && !video.ended) schedule();
    return () => {
      if (frame !== 0) cancelAnimationFrame(frame);
      for (const type of events) video.removeEventListener(type, schedule);
    };
  }, [runtime, chords, visible]);

  if (!current) return null;
  return (
    <Link
      to="/harmony/$videoId"
      params={{ videoId }}
      search={{ section: current.sectionIndex, bar: current.bar }}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-primary/35 bg-primary/12 px-2 py-0.5 text-xs text-primary transition-colors hover:bg-primary/20"
      title={t("harmony.currentChordHint", { bar: current.bar })}
      data-testid="player-current-chord"
      data-bar={current.bar}
    >
      <span className="font-medium">{current.symbol}</span>
      {current.numeral && <span className="text-muted-foreground">{current.numeral}</span>}
    </Link>
  );
}

/** Whether the sheet music was shown when the player was last used. */
function loadSheetMusicOpen(): boolean {
  try {
    return localStorage.getItem(SHEET_MUSIC_KEY) === "open";
  } catch {
    return false;
  }
}

function loadPanel(): { open: boolean; tab: PanelTab } {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PANEL_KEY) ?? "null");
    if (typeof stored === "object" && stored !== null && "open" in stored && "tab" in stored) {
      return {
        open: stored.open === true,
        tab: stored.tab === "comments" ? "comments" : "markers",
      };
    }
  } catch {
    // Unreadable: start closed.
  }
  return { open: false, tab: "markers" };
}
