import type { Video } from "@segno/api-client";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { KeySignature } from "./key-signature";
import {
  alteredBySignature,
  type KeyInfo,
  keyInfo,
  keyName,
  noteName,
  signatureShort,
} from "./musical-keys";

function knownKeys(keys: readonly string[]): KeyInfo[] {
  return keys.map(keyInfo).filter((info): info is KeyInfo => info !== null);
}

/**
 * The key the song is written in, in short ("Mi♭ mayor · 3♭: Si♭ Mi♭ La♭"); a click shows its
 * key signature drawn, its scale and the other keys the song passes through. Nothing when the
 * key is not noted.
 */
export function SongKey({ video, className }: { video: Video; className?: string }) {
  const { t, i18n } = useTranslation();
  const info = keyInfo(video.key);
  if (!info) return null;
  const language = i18n.language;
  const others = knownKeys(video.other_keys);
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={cn(
              "relative min-w-0 truncate rounded-sm text-left text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
              className,
            )}
            title={t("musicalKeys.title")}
            data-testid="video-key"
            data-key={info.key}
          />
        }
      >
        <span className="text-foreground/80">{keyName(info, language)}</span>
        {" · "}
        {info.signature === 0
          ? t("musicalKeys.signatureNone")
          : `${signatureShort(info.signature)}: ${info.accidentals
              .map((pitch) => noteName(pitch, language))
              .join(" ")}`}
        {others.length > 0 && ` · ${t("musicalKeys.more", { count: others.length })}`}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto max-w-[min(34rem,95vw)] gap-3 p-3">
        <div className="flex flex-col gap-3" data-testid="key-details">
          <KeyDetails info={info} />
          {others.length > 0 && (
            <>
              <Separator />
              <h3 className="text-xs font-medium text-muted-foreground">
                {t("musicalKeys.otherKeys")}
              </h3>
              {others.map((other) => (
                <KeyDetails key={other.key} info={other} small />
              ))}
            </>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** One key: its signature drawn, what it alters, its scale and, for a minor key, its leading
 * tone. */
export function KeyDetails({ info, small = false }: { info: KeyInfo; small?: boolean }) {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const count = Math.abs(info.signature);
  const relative = keyInfo(info.relative);
  const leading = info.leadingTone;
  const accidentals =
    count === 0
      ? t("musicalKeys.signatureNone")
      : `${t(info.signature > 0 ? "musicalKeys.sharps" : "musicalKeys.flats", { count })}: ${info.accidentals
          .map((pitch) => noteName(pitch, language))
          .join(" ")}`;
  return (
    <div className="flex items-center gap-3" data-testid="key" data-key={info.key}>
      <KeySignature
        signature={info.signature}
        label={`${t("musicalKeys.signature")}: ${accidentals}`}
        scale={small ? 1 : 1.5}
      />
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1 text-sm">
        <dt className="col-span-2 font-medium">
          {keyName(info, language)}
          {relative && (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {t("musicalKeys.relative")}: {keyName(relative, language)}
            </span>
          )}
        </dt>
        <dt className="text-xs text-muted-foreground">{t("musicalKeys.signature")}</dt>
        <dd data-testid="key-accidentals">{accidentals}</dd>
        <dt className="text-xs text-muted-foreground">
          {info.mode === "minor" ? t("musicalKeys.scaleMinor") : t("musicalKeys.scale")}
        </dt>
        <dd data-testid="key-scale">
          {info.scale.map((pitch) => noteName(pitch, language)).join(" ")}
        </dd>
        {leading && (
          <>
            <dt className="text-xs text-muted-foreground">{t("musicalKeys.leadingTone")}</dt>
            <dd>
              {noteName(leading, language, alteredBySignature(info, leading.letter))}
              <span className="ml-1.5 text-xs text-muted-foreground">
                ({t("musicalKeys.leadingToneHint")})
              </span>
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}
