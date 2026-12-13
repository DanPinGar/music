import { describe, expect, it } from "vitest";
import { buildIssueUrl, RELEASES_URL, userGuideUrl } from "./support";

describe("support URLs", () => {
  it("points strictly inside the Segno GitHub repository", () => {
    const issue = buildIssueUrl({ version: "0.1.0", summary: "Playback glitch" });
    expect(issue.startsWith("https://github.com/DanPinGar/music/issues/new?")).toBe(true);
    expect(issue).toContain("0.1.0");
    expect(issue).toContain("Playback+glitch");

    expect(userGuideUrl("es")).toBe(
      "https://github.com/DanPinGar/music/blob/main/docs/guide/es/README.md",
    );
    expect(userGuideUrl("es-ES")).toBe(
      "https://github.com/DanPinGar/music/blob/main/docs/guide/es/README.md",
    );
    expect(userGuideUrl("en")).toBe(
      "https://github.com/DanPinGar/music/blob/main/docs/guide/en/README.md",
    );
    expect(RELEASES_URL).toBe("https://github.com/DanPinGar/music/releases");
  });
});
