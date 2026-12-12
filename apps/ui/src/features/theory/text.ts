/**
 * Text written in both of the app's languages, side by side, for the long content of the
 * Theory and Exams tabs (the short labels of the interface live in the locale files).
 */

export interface Text {
  readonly es: string;
  readonly en: string;
}

export function tx(es: string, en: string): Text {
  return { es, en };
}

/** The text in `language` (Spanish for "es…", English otherwise). */
export function pick(text: Text, language: string): string {
  return language.startsWith("es") ? text.es : text.en;
}

/** Text compared without case or accents ("cadencia" finds "Cadencia"). */
export function folded(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/**
 * Markdown written indented in the code: the common indentation and the blank lines around it
 * are taken away, so indented lines do not read as code blocks.
 */
export function md(strings: TemplateStringsArray, ...values: unknown[]): string {
  const raw = strings.reduce(
    (text, part, index) => text + part + (index < values.length ? String(values[index]) : ""),
    "",
  );
  const lines = raw.replace(/^\n+|\s+$/g, "").split("\n");
  const indent = Math.min(
    ...lines.filter((line) => line.trim()).map((line) => line.length - line.trimStart().length),
  );
  return lines.map((line) => line.slice(indent)).join("\n");
}
