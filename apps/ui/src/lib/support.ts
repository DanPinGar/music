const REPO_BASE = "https://github.com/DanPinGar/music";

export interface IssueTemplateInput {
  readonly version?: string;
  readonly summary?: string;
  readonly detail?: string;
}

/**
 * Builds a pre-filled GitHub issue URL containing only non-personal environment info so the user
 * can review everything before posting and optionally attach a sanitized diagnostics ZIP.
 */
export function buildIssueUrl({ version, summary, detail }: IssueTemplateInput = {}): string {
  const params = new URLSearchParams();
  if (summary) params.set("title", summary);

  const envLines = [
    `- Segno version: ${version ?? "unknown"}`,
    `- Platform: ${typeof navigator !== "undefined" ? navigator.platform || "unknown" : "unknown"}`,
  ];
  const sections = [
    "### Describe the issue",
    detail ? `\`\`\`\n${detail}\n\`\`\`` : "<!-- What happened, and what did you expect? -->",
    "",
    "### Steps to reproduce",
    "1. ",
    "2. ",
    "",
    "### Environment",
    ...envLines,
    "",
    "### Diagnostics bundle (optional)",
    "<!-- You can export a sanitized ZIP from Segno (Ctrl+K → Export diagnostics) and drop it here. It contains no song titles or library database. -->",
  ];
  params.set("body", sections.join("\n"));
  return `${REPO_BASE}/issues/new?${params.toString()}`;
}

/** Public URL of the bilingual user guide on GitHub for the active UI language. */
export function userGuideUrl(language: string): string {
  const lang = language.toLowerCase().startsWith("es") ? "es" : "en";
  return `${REPO_BASE}/blob/main/docs/guide/${lang}/README.md`;
}

/** Public releases page (used on macOS unsigned updates or manual downloads). */
export const RELEASES_URL = `${REPO_BASE}/releases`;
