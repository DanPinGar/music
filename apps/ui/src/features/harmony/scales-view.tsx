import type { Harmony, Video } from "@segno/api-client";
import {
  BookOpenIcon,
  LoaderCircleIcon,
  type LucideIcon,
  PlayIcon,
  RotateCcwIcon,
  SquareIcon,
} from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { keyInfo, keyName, type MusicalKey, noteName } from "@/features/library/musical-keys";
import { cn } from "@/lib/utils";
import { type Hands, type ScalePlayback, scalePlayer } from "./scale-player";
import { ScaleStaff } from "./scale-staff";
import { HANON_KEYS, type Scale, type SongKey, scalesOfKey, songKeys, TEMPOS } from "./scales";

const SETTINGS_KEY = "segno.scales";
const HANDS: readonly Hands[] = ["both", "right", "left"];
const HANON_TITLE =
  "Charles-Louis Hanon, The Virtuoso Pianist in Sixty Exercises, No. 39: The 12 Major Scales, and the 12 Minor Scales (G. Schirmer, 1928)";
const HANON_URL = "https://archive.org/details/hanonvirtuosopia00hano";

interface Settings {
  readonly tempo: number;
  readonly hands: Hands;
}

const DEFAULT_SETTINGS: Settings = { tempo: 60, hands: "both" };

function storedSettings(): Settings {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null");
    if (stored && typeof stored === "object") {
      const { tempo, hands } = stored as Record<string, unknown>;
      return {
        tempo: TEMPOS.find((known) => known === tempo) ?? DEFAULT_SETTINGS.tempo,
        hands: HANDS.find((known) => known === hands) ?? DEFAULT_SETTINGS.hands,
      };
    }
  } catch {
    // Unreadable: the defaults.
  }
  return DEFAULT_SETTINGS;
}

function storeSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Storage unavailable: the settings reset on the next visit.
  }
}

/**
 * The scales of a song's keys (its main key, the others it passes through and those of its
 * analysed sections) with Hanon's fingering, each to listen to; and any other of his 24 keys
 * on demand.
 */
export function ScalesView({ video, harmony }: { video: Video; harmony: Harmony | null }) {
  const { t, i18n } = useTranslation();
  const keys = songKeys(video.key, video.other_keys, harmony?.sections ?? []);
  const [picked, setPicked] = useState<MusicalKey | null>(null);
  const [settings, setSettings] = useState(storedSettings);
  const playback = useSyncExternalStore(scalePlayer.subscribe, scalePlayer.state);
  const change = (next: Partial<Settings>) => {
    const merged = { ...settings, ...next };
    setSettings(merged);
    storeSettings(merged);
  };

  // A scale stops when the song changes or the page closes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: it runs per song on purpose
  useEffect(() => {
    setPicked(null);
    return () => scalePlayer.stop();
  }, [video.id]);

  const play = (id: string, scale: Scale) => {
    if (playback?.id === id && playback.status !== "failed") scalePlayer.stop();
    else void scalePlayer.play(id, scale.notes, settings.tempo, settings.hands);
  };

  return (
    <div className="flex flex-col gap-6" data-testid="scales">
      <div className="flex flex-col gap-3">
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          {t("scales.intro")}
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <label className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">{t("scales.tempo")}</span>
            <select
              value={settings.tempo}
              onChange={(event) => change({ tempo: Number(event.currentTarget.value) })}
              title={t("scales.tempoHint")}
              className="h-7 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 [&_option]:bg-popover [&_option]:text-popover-foreground"
              data-testid="scales-tempo"
            >
              {TEMPOS.map((tempo) => (
                <option key={tempo} value={tempo}>
                  {t("scales.tempoValue", { tempo })}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-1.5">
            <span className="mr-0.5 text-xs text-muted-foreground">{t("scales.hands")}</span>
            {HANDS.map((hands) => (
              <button
                key={hands}
                type="button"
                aria-pressed={settings.hands === hands}
                onClick={() => change({ hands })}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs transition-colors hover:bg-muted",
                  settings.hands === hands
                    ? "border-primary bg-primary/10 text-foreground"
                    : "text-muted-foreground",
                )}
                data-testid="scales-hands"
                data-hands={hands}
              >
                {t(`scales.handsOption.${hands}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {keys.length === 0 && <p className="text-sm text-muted-foreground">{t("scales.noKey")}</p>}
      {keys.map((songKey) => (
        <KeyScales
          key={songKey.key}
          id="song"
          songKey={songKey}
          playback={playback}
          hands={settings.hands}
          onPlay={play}
        />
      ))}

      <section className="flex flex-col gap-3" data-testid="scales-all">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-heading text-base font-semibold">{t("scales.all")}</h3>
          <p className="text-xs text-muted-foreground">{t("scales.allHint")}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {HANON_KEYS.map((key) => {
            const info = keyInfo(key);
            return (
              info && (
                <button
                  key={key}
                  type="button"
                  aria-pressed={picked === key}
                  onClick={() => setPicked(picked === key ? null : key)}
                  className={cn(
                    "rounded-full border px-2.5 py-0.5 text-xs transition-colors hover:bg-muted",
                    picked === key
                      ? "border-primary bg-primary/10 text-foreground"
                      : "text-muted-foreground",
                  )}
                  data-testid="scales-pick"
                  data-key={key}
                >
                  {keyName(info, i18n.language)}
                </button>
              )
            );
          })}
        </div>
        {picked && (
          <KeyScales
            id="pick"
            songKey={{ key: picked, main: false, sections: [] }}
            playback={playback}
            hands={settings.hands}
            onPlay={play}
            fromSong={false}
          />
        )}
      </section>

      <footer className="flex flex-col gap-1.5 border-t pt-4" data-testid="scales-sources">
        <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <BookOpenIcon className="size-3.5" />
          {t("harmony.sources")}
        </h3>
        <p className="text-xs text-muted-foreground">
          <span className="text-foreground/80">{HANON_TITLE}</span>
          {" · "}
          <span className="select-all break-all" title={HANON_URL}>
            {HANON_URL}
          </span>
        </p>
      </footer>
    </div>
  );
}

/** A key's scales: one for a major key, the harmonic and melodic forms for a minor one. */
function KeyScales({
  id,
  songKey,
  playback,
  hands,
  onPlay,
  fromSong = true,
}: {
  /** Tells apart the same key shown twice (the song's, and one picked). */
  id: string;
  songKey: SongKey;
  playback: ScalePlayback | null;
  hands: Hands;
  onPlay: (id: string, scale: Scale) => void;
  fromSong?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const info = keyInfo(songKey.key);
  if (!info) return null;
  const scales = scalesOfKey(songKey.key);
  const hanonKey = scales[0]?.hanonKey;
  const hanonInfo = hanonKey ? keyInfo(hanonKey) : null;
  const where = !fromSong
    ? null
    : songKey.main
      ? t("scales.main")
      : songKey.sections.length > 0
        ? t("scales.inSections", { sections: songKey.sections.join(", ") })
        : t("scales.alsoIn");
  return (
    <section
      className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10"
      data-testid="scales-key"
      data-key={songKey.key}
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h3 className="font-heading text-base font-semibold">{keyName(info, i18n.language)}</h3>
        {where && <span className="text-sm text-muted-foreground">{where}</span>}
        {hanonInfo && (
          <span className="text-xs text-muted-foreground">
            {t("scales.hanonSpelling", { key: keyName(hanonInfo, i18n.language) })}
          </span>
        )}
      </div>
      {scales.map((scale) => {
        const scaleId = `${id}:${scale.key}:${scale.form}`;
        const state = playback?.id === scaleId ? playback : null;
        const name = t(`scales.form.${scale.form}`);
        return (
          <div
            key={scale.form}
            className="flex flex-col gap-1.5"
            data-testid="scale"
            data-key={scale.key}
            data-form={scale.form}
            data-right={scale.notes.map((note) => note.right).join(" ")}
            data-left={scale.notes.map((note) => note.left).join(" ")}
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h4 className="text-sm font-medium">{name}</h4>
              <span className="text-xs text-muted-foreground">
                {scale.hanonForm
                  ? t("scales.hanonForm", { form: scale.hanonForm })
                  : t("scales.hanon")}
              </span>
              {scale.form !== "major" && (
                <span className="text-xs text-muted-foreground">
                  {t(`scales.formHint.${scale.form}`)}
                </span>
              )}
              <PlayButton state={state} onClick={() => onPlay(scaleId, scale)} />
            </div>
            <ScaleStaff
              scale={scale}
              info={info}
              step={state?.status === "playing" ? state.step : null}
              hands={hands}
              label={`${keyName(info, i18n.language)}, ${name}: ${scale.notes.map((note) => `${noteName(note.pitch, i18n.language)} ${note.right}/${note.left}`).join(", ")}`}
            />
          </div>
        );
      })}
    </section>
  );
}

function PlayButton({ state, onClick }: { state: ScalePlayback | null; onClick: () => void }) {
  const { t } = useTranslation();
  const status = state?.status ?? "idle";
  const looks: Record<typeof status, [LucideIcon, string]> = {
    idle: [PlayIcon, t("scales.play")],
    loading: [LoaderCircleIcon, t("scales.loading")],
    playing: [SquareIcon, t("scales.stop")],
    failed: [RotateCcwIcon, t("scales.retry")],
  };
  const [Icon, label] = looks[status];
  return (
    <Button
      variant="outline"
      size="sm"
      className="ml-auto"
      onClick={onClick}
      title={status === "failed" ? t("scales.failed") : undefined}
      data-testid="scale-play"
      data-state={status}
    >
      <Icon className={cn(status === "loading" && "animate-spin")} />
      {label}
    </Button>
  );
}
