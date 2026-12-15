import { useState } from "react";
import { useTranslation } from "react-i18next";
import { pick } from "@/features/theory/text";
import { cn } from "@/lib/utils";
import { type Musician, portraitUrl } from "./musicians";
import { PERIOD_STYLES } from "./periods";

type Size = "xxs" | "xs" | "sm" | "md" | "lg" | "portrait";

const SIZES: Readonly<Record<Size, string>> = {
  xxs: "size-4 rounded-full text-[8px]",
  xs: "size-5 rounded-full text-[9px]",
  sm: "size-7 rounded-full text-[10px]",
  md: "size-8 rounded-full text-xs",
  lg: "size-14 rounded-full text-base",
  portrait: "h-28 w-24 rounded-lg text-lg",
};

function initialsOf(name: string): string {
  const words = name
    .replace(/[«»""]/g, "")
    .trim()
    .split(/\s+/);
  return `${words[0]?.[0] ?? ""}${words.at(-1)?.[0] ?? ""}`.toUpperCase();
}

/**
 * Public-domain portrait of a musician, framed on their face (`portraitPosition`), with a subtle
 * period-coloured ring and an initials fallback if the image cannot load.
 */
export function MusicianAvatar({
  musician,
  size = "md",
  ring = true,
  className,
}: {
  musician: Musician;
  size?: Size;
  ring?: boolean;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const [failedId, setFailedId] = useState<string | null>(null);
  const failed = failedId === musician.id;
  const label = pick(musician.name, i18n.language);
  const accent = PERIOD_STYLES[musician.period];

  if (failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex shrink-0 items-center justify-center bg-muted font-heading font-semibold text-muted-foreground select-none",
          ring && `ring-1 ${accent.ring}`,
          SIZES[size],
          className,
        )}
      >
        {initialsOf(label)}
      </span>
    );
  }

  return (
    <img
      key={musician.id}
      src={portraitUrl(musician)}
      alt={label}
      loading="lazy"
      decoding="async"
      onError={() => setFailedId(musician.id)}
      style={{ objectPosition: musician.portraitPosition }}
      className={cn(
        "shrink-0 bg-muted object-cover",
        ring && `ring-1 ${accent.ring}`,
        SIZES[size],
        className,
      )}
      data-testid="musician-portrait"
      data-musician={musician.id}
    />
  );
}
