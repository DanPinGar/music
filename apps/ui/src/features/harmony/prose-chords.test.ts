import { describe, expect, it } from "vitest";
import { pitchClasses } from "@/features/music/theory";
import { chordsOfProse, playHref, proseMarker, proseOfHref } from "./prose-chords";

/** The pitch classes of each chord a piece of prose plays. */
function heard(text: string, key?: string): number[][] | null {
  return (
    chordsOfProse(text, key)?.map((chord) =>
      [...pitchClasses(chord.pitches)].sort((a, b) => a - b),
    ) ?? null
  );
}

/** The pieces of a text the marker finds. */
function marked(text: string, key?: string): string[] {
  return proseMarker(key)(text).map((mark) => text.slice(mark.index, mark.index + mark.length));
}

describe("chords in the prose", () => {
  it("reads chord names in Spanish", () => {
    expect(heard("La7")).toEqual([[1, 4, 7, 9]]);
    expect(heard("Rem6")).toEqual([[2, 5, 9, 11]]);
    expect(heard("Mi♭7")).toEqual([[1, 3, 7, 10]]);
    expect(heard("Fa♯m7♭5")).toEqual([[0, 4, 6, 9]]);
    expect(chordsOfProse("Do7/Sol", null)?.[0]?.bass).toEqual({ letter: "G", alter: 0 });
    expect(heard("La7–Rem6")).toHaveLength(2);
  });

  it("reads numerals in the key of the place", () => {
    expect(heard("ii–V–I", "C major")).toEqual([
      [2, 5, 9],
      [2, 7, 11],
      [0, 4, 7],
    ]);
    expect(heard("ii–V–I")).toBeNull();
  });

  it("marks chords and progressions, but not notes or articles", () => {
    const text = "La armonía va de La7 a Rem6; luego La7–Rem, con Mi♭ en el bajo y un ii–V–I.";
    expect(marked(text)).toEqual(["La7", "Rem6", "La7–Rem"]);
    expect(marked(text, "D minor")).toEqual(["La7", "Rem6", "La7–Rem", "ii–V–I"]);
    expect(marked("V7 sola no es una progresión", "C major")).toEqual([]);
    expect(marked("Sol7sus4 · Do", "C major")).toEqual(["Sol7sus4"]);
  });

  it("reads raised and lowered figures, and the key named after a progression", () => {
    expect(heard("La⁷")).toEqual([[1, 4, 7, 9]]);
    expect(heard("I⁶₄ – V⁷ – I", "C major")?.map((chord) => chord.length)).toEqual([3, 4, 3]);
    const text = "En Do mayor llega iiø⁶₅ – V – i de Mi menor, y luego ii – V⁴₂/V – V.";
    const marks = proseMarker("C major")(text);
    expect(marks.map((mark) => text.slice(mark.index, mark.index + mark.length))).toEqual([
      "iiø⁶₅ – V – i",
      "ii – V⁴₂/V – V",
    ]);
    expect(marks.map((mark) => proseOfHref(mark.href))).toEqual([
      { text: "iiø⁶₅ – V – i", key: "E minor" },
      { text: "ii – V⁴₂/V – V" },
    ]);
    expect(proseMarker(null)("V – i de Mi menor")).toHaveLength(1);
  });

  it("links to what it plays", () => {
    expect(proseOfHref(playHref("La7–Rem6"))).toEqual({ text: "La7–Rem6" });
    expect(proseOfHref(playHref("V–i", "E minor"))).toEqual({ text: "V–i", key: "E minor" });
    expect(proseOfHref("#term/vamp")).toBeNull();
  });
});
