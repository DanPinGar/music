import { describe, expect, it } from "vitest";
import { shouldAutoCheck } from "./use-updates";

describe("shouldAutoCheck", () => {
  it("runs when never checked or after 24 hours, and skips within 24 hours", () => {
    const now = 1_700_000_000_000;
    const day = 24 * 60 * 60 * 1000;
    expect(shouldAutoCheck(null, now)).toBe(true);
    expect(shouldAutoCheck(Number.NaN, now)).toBe(true);
    expect(shouldAutoCheck(now - day + 1_000, now)).toBe(false);
    expect(shouldAutoCheck(now - day, now)).toBe(true);
    expect(shouldAutoCheck(now - day - 60_000, now)).toBe(true);
  });
});
