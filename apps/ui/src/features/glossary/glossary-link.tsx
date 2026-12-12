import { Link } from "@tanstack/react-router";
import { BookAIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ProsePlay } from "@/features/harmony/chord-play";
import { proseOfHref } from "@/features/harmony/prose-chords";
import { pick } from "@/features/theory/text";
import { glossaryOfHref, termOfHref } from "./find-terms";
import { termById } from "./terms";

/** The small icon after a word of the glossary, which opens its entry. */
export function GlossaryIcon({ id }: { id: string }) {
  const { t, i18n } = useTranslation();
  const term = termById(id);
  if (!term) return null;
  const label = t("glossary.open", { term: pick(term.title, i18n.language) });
  return (
    <Link
      to="/glossary"
      search={{ term: id }}
      className="ml-0.5 inline-flex align-[-0.125em] text-muted-foreground transition-colors hover:text-sky-300"
      title={label}
      aria-label={label}
      data-testid="glossary-link"
      data-term={id}
    >
      <BookAIcon className="size-3.5" />
    </Link>
  );
}

/** A link written by hand to an entry of the glossary: `[stretto](#glossary/stretto)`. */
export function GlossaryWord({ id, children }: { id: string; children: ReactNode }) {
  return (
    <Link
      to="/glossary"
      search={{ term: id }}
      className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:decoration-sky-300"
      data-testid="glossary-word"
      data-term={id}
    >
      {children}
    </Link>
  );
}

/**
 * Draws a link of the Markdown that is the glossary's or plays: a word found in the text (it
 * stays, with the glossary's icon after it), a link written by hand to the glossary, or a chord
 * or progression of the prose (with a button to hear it, in `musicKey`). Any other link is drawn
 * by `other`.
 */
export function MarkedLink({
  href,
  children,
  musicKey,
  other,
}: {
  href: string | undefined;
  children: ReactNode;
  musicKey?: string | null;
  other: () => ReactNode;
}) {
  const term = termOfHref(href);
  if (term !== null && termById(term)) {
    return (
      <span className="whitespace-nowrap">
        {children}
        <GlossaryIcon id={term} />
      </span>
    );
  }
  const word = glossaryOfHref(href);
  if (word !== null && termById(word)) return <GlossaryWord id={word}>{children}</GlossaryWord>;
  const prose = proseOfHref(href);
  if (prose !== null) {
    return (
      <span className="whitespace-nowrap">
        {children}
        <ProsePlay text={prose.text} musicKey={prose.key ?? musicKey} />
      </span>
    );
  }
  return other();
}
