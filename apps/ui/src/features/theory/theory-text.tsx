import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { chordSymbol, parseNumeral } from "@/features/harmony/notation";
import { RomanNumeral } from "@/features/harmony/roman-numeral";
import { cn } from "@/lib/utils";
import { sectionOfTopic } from "./content";

/**
 * Notation written as code in the theory's text: a Roman numeral printed as in harmony books,
 * a chord symbol with ♭ and ♯, or anything else (a time signature, "7b9") as written.
 */
export function Notation({ text }: { text: string }) {
  if (parseNumeral(text)) return <RomanNumeral numeral={text} className="text-[1.05em]" />;
  if (/^[A-G]/.test(text)) {
    return <span className="font-medium whitespace-nowrap">{chordSymbol(text)}</span>;
  }
  return (
    <span className="whitespace-nowrap tabular-nums">
      {text.replace(/b(?=\d)/g, "♭").replace(/#/g, "♯")}
    </span>
  );
}

/** A link to another topic of the Theory tab ("#cadences.plagal"), or text if it is not one. */
function TopicLink({ href, children }: { href: string | undefined; children: ReactNode }) {
  const topic = href?.startsWith("#") ? href.slice(1) : null;
  const section = topic ? sectionOfTopic(topic) : undefined;
  if (!topic || !section) {
    return (
      <span className="underline decoration-dotted" title={href}>
        {children}
      </span>
    );
  }
  return (
    <Link
      to="/theory/$section"
      params={{ section: section.id }}
      search={{ topic }}
      className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:decoration-sky-300"
      data-testid="theory-link"
      data-topic={topic}
    >
      {children}
    </Link>
  );
}

const COMPONENTS: Components = {
  a: ({ href, children }) => <TopicLink href={href}>{children}</TopicLink>,
  code: ({ children }) => <Notation text={String(children)} />,
  pre: ({ children }) => <>{children}</>,
};

const INLINE: Components = { ...COMPONENTS, p: ({ children }) => <>{children}</> };

/**
 * The Markdown of the Theory and Exams tabs: links to other topics are followed, and code is
 * notation. `inline` keeps a single paragraph inside the line (a question, an answer).
 */
export function TheoryText({
  text,
  inline = false,
  className,
}: {
  text: string;
  inline?: boolean;
  className?: string;
}) {
  if (inline) {
    return (
      <span className={className}>
        <Markdown remarkPlugins={[remarkGfm]} components={INLINE}>
          {text}
        </Markdown>
      </span>
    );
  }
  return (
    <div
      className={cn(
        "text-sm leading-relaxed break-words",
        "[&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5 [&_li+li]:mt-1",
        "[&_p+p]:mt-2.5 [&_p+ul]:mt-1.5 [&_p+ol]:mt-1.5 [&_ul+p]:mt-2.5 [&_ol+p]:mt-2.5",
        "[&_strong]:font-semibold [&_em]:italic",
        "[&_table]:my-3 [&_th]:pr-6 [&_th]:pb-1 [&_th]:text-left [&_th]:font-semibold",
        "[&_td]:pr-6 [&_td]:py-0.5 [&_td]:align-top [&_thead]:border-b [&_thead]:border-border",
        className,
      )}
    >
      <Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {text}
      </Markdown>
    </div>
  );
}
