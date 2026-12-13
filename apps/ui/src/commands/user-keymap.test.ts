import { describe, expect, it } from "vitest";
import { CommandRegistry } from "./registry";

describe("CommandRegistry custom keyboard overrides", () => {
  it("applies custom bindings, resolves conflicts, and resets cleanly to defaults", () => {
    const registry = new CommandRegistry();
    registry.registerAll([
      { id: "a", title: "commands.togglePlay", group: "playback", keys: ["Space"], run: () => {} },
      { id: "b", title: "commands.replay", group: "playback", keys: ["Backspace"], run: () => {} },
    ]);

    expect(registry.bindingsOf("a")).toEqual(["Space"]);
    expect(registry.isCustom("a")).toBe(false);

    // Rebind "a" to "Backspace" — displaces "b".
    const result = registry.setBinding("a", "backspace");
    expect(result.displaced).toBe("b");
    expect(registry.bindingsOf("a")).toEqual(["Backspace"]);
    expect(registry.bindingsOf("b")).toEqual([]);
    expect(registry.findByBinding("Backspace")?.id).toBe("a");
    expect(registry.findByBinding("Space")).toBeUndefined();
    expect(registry.isCustom("a")).toBe(true);
    expect(registry.hasCustomBindings()).toBe(true);

    // Resetting "a" restores "Space"; resetting all restores everything.
    registry.resetBinding("a");
    expect(registry.bindingsOf("a")).toEqual(["Space"]);
    expect(registry.isCustom("a")).toBe(false);

    registry.resetAllBindings();
    expect(registry.bindingsOf("b")).toEqual(["Backspace"]);
    expect(registry.hasCustomBindings()).toBe(false);
  });
});
