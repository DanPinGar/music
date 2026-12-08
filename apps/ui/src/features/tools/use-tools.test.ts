import type { Tool, ToolName } from "@segno/api-client";
import { describe, expect, it } from "vitest";
import { downloadsReady } from "./use-tools";

const tool = (name: ToolName, version: string | null): Tool => ({
  name,
  state: version ? "external" : "missing",
  version,
  progress: null,
  pending_version: null,
  checked_at: null,
  error: null,
});

describe("downloadsReady", () => {
  const found = [tool("ffmpeg", "8.0"), tool("yt-dlp", "2026.11.23"), tool("deno", "2.9.8")];

  it("needs ffmpeg, yt-dlp and Deno but not uv, which only the engine needs", () => {
    expect(downloadsReady([...found, tool("uv", null)])).toBe(true);
    expect(downloadsReady([...found, tool("uv", "0.9.0")])).toBe(true);
  });

  it("waits for a download tool still missing", () => {
    expect(
      downloadsReady([tool("ffmpeg", "8.0"), tool("yt-dlp", null), tool("deno", "2.9.8")]),
    ).toBe(false);
  });

  it("does not block before the tools are known", () => {
    expect(downloadsReady(undefined)).toBe(true);
  });
});
