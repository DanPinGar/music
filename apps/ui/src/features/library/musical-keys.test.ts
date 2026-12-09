import { describe, expect, it } from "vitest";
import {
  alteredBySignature,
  KEYS,
  type KeyInfo,
  keyInfo,
  keyName,
  noteName,
  signatureShort,
} from "./musical-keys";

function notes(info: KeyInfo | null, language = "en"): string[] {
  return (info?.scale ?? []).map((pitch) => noteName(pitch, language));
}

describe("keyInfo", () => {
  it("reads the signature, its accidentals and the scale of a major key", () => {
    const info = keyInfo("Eb major");
    expect(info?.signature).toBe(-3);
    expect(info?.accidentals.map((pitch) => noteName(pitch, "es"))).toEqual(["Si♭", "Mi♭", "La♭"]);
    expect(notes(info)).toEqual(["E♭", "F", "G", "A♭", "B♭", "C", "D"]);
    expect(info?.relative).toBe("C minor");
    expect(info?.leadingTone).toBeNull();
  });

  it("gives minor keys their natural scale and the raised seventh", () => {
    const info = keyInfo("C minor");
    expect(notes(info, "es")).toEqual(["Do", "Re", "Mi♭", "Fa", "Sol", "La♭", "Si♭"]);
    const leading = info?.leadingTone;
    expect(leading && noteName(leading, "es", true)).toBe("Si♮");
    expect(info && leading && alteredBySignature(info, leading.letter)).toBe(true);
    expect(keyInfo("A minor")?.leadingTone).toEqual({ letter: "G", alter: 1 });
    // Seven sharps: the seventh, already sharp, becomes a double sharp.
    const sharpest = keyInfo("A# minor");
    expect(sharpest?.leadingTone && noteName(sharpest.leadingTone, "en")).toBe("G𝄪");
    expect(notes(sharpest)).toEqual(["A♯", "B♯", "C♯", "D♯", "E♯", "F♯", "G♯"]);
  });

  it("spells every key's scale with each letter once", () => {
    for (const key of KEYS) {
      const info = keyInfo(key);
      const letters = new Set(info?.scale.map((pitch) => pitch.letter));
      expect(letters.size, key).toBe(7);
      expect(info?.accidentals.length, key).toBe(Math.abs(info?.signature ?? 0));
      expect(keyInfo(info?.relative)?.signature, key).toBe(info?.signature);
    }
  });

  it("knows only the thirty keys", () => {
    expect(keyInfo("H major")).toBeNull();
    expect(keyInfo(null)).toBeNull();
    expect(keyInfo("eb major")).toBeNull();
  });
});

describe("names", () => {
  it("says keys and signatures the way each language does", () => {
    const info = keyInfo("F# minor");
    expect(info && keyName(info, "es")).toBe("Fa♯ menor");
    expect(info && keyName(info, "en")).toBe("F♯ minor");
    expect(signatureShort(-3)).toBe("3♭");
    expect(signatureShort(2)).toBe("2♯");
    expect(signatureShort(0)).toBe("0");
  });
});
