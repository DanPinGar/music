import { describe, expect, it } from "vitest";
import { parseMidiBytes, parseMusicXml } from "./import-notes";

function vlq(value: number): number[] {
  const out = [value & 0x7f];
  let rest = value >> 7;
  while (rest > 0) {
    out.push(0x80 | (rest & 0x7f));
    rest >>= 7;
  }
  return out.reverse();
}

function makeTrack(events: Array<{ delta: number; bytes: number[] }>): number[] {
  const body: number[] = [];
  for (const event of events) {
    body.push(...vlq(event.delta), ...event.bytes);
  }
  body.push(0x00, 0xff, 0x2f, 0x00);
  return [
    0x4d,
    0x54,
    0x72,
    0x6b,
    (body.length >>> 24) & 0xff,
    (body.length >>> 16) & 0xff,
    (body.length >>> 8) & 0xff,
    body.length & 0xff,
    ...body,
  ];
}

function makeSmf(division: number, tracks: number[][]): Uint8Array {
  const header = [
    0x4d,
    0x54,
    0x68,
    0x64,
    0,
    0,
    0,
    6,
    0,
    1,
    (tracks.length >>> 8) & 0xff,
    tracks.length & 0xff,
    (division >>> 8) & 0xff,
    division & 0xff,
  ];
  return new Uint8Array([...header, ...tracks.flat()]);
}

describe("parseMidiBytes", () => {
  it("parses multi-track MIDI with tempo changes, running status, and piano hand names", () => {
    const tempoTrack = makeTrack([
      // 120 bpm (500 000 us) at tick 0; 60 bpm (1 000 000 us) at tick 480 (0.5 s).
      { delta: 0, bytes: [0xff, 0x51, 0x03, 0x07, 0xa1, 0x20] },
      { delta: 480, bytes: [0xff, 0x51, 0x03, 0x0f, 0x42, 0x40] },
    ]);
    const rightTrack = makeTrack([
      { delta: 0, bytes: [0xff, 0x03, 10, ...Array.from("Right hand", (c) => c.charCodeAt(0))] },
      // C4 from tick 0 to 480 (0.0 s to 0.5 s at 120 bpm), then E4 from 480 to 960 (0.5 s to 1.5 s at 60 bpm) via running status.
      { delta: 0, bytes: [0x90, 60, 90] },
      { delta: 480, bytes: [60, 0] },
      { delta: 0, bytes: [64, 84] },
      { delta: 480, bytes: [0x80, 64, 0] },
    ]);
    const leftTrack = makeTrack([
      { delta: 0, bytes: [0xff, 0x03, 9, ...Array.from("Left hand", (c) => c.charCodeAt(0))] },
      { delta: 0, bytes: [0x91, 48, 72] },
      { delta: 960, bytes: [0x81, 48, 0] },
    ]);

    const notes = parseMidiBytes(makeSmf(480, [tempoTrack, rightTrack, leftTrack]));
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatchObject({
      pitch: 48,
      onset: 0,
      offset: 1.5,
      velocity: 72,
      hand: "L",
      sources: ["user"],
    });
    expect(notes[1]).toMatchObject({
      pitch: 60,
      onset: 0,
      offset: 0.5,
      velocity: 90,
      hand: "R",
    });
    expect(notes[2]).toMatchObject({
      pitch: 64,
      onset: 0.5,
      offset: 1.5,
      velocity: 84,
      hand: "R",
    });
  });

  it("rejects non-MIDI data", () => {
    expect(() => parseMidiBytes(new Uint8Array([1, 2, 3, 4]))).toThrow(/MThd/);
  });
});

describe("parseMusicXml", () => {
  it("parses partwise MusicXML with chords, backup, staff hands, ties, and tempo", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions></attributes>
      <direction><sound tempo="120"/></direction>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration>
        <staff>1</staff>
        <tie type="start"/>
      </note>
      <note>
        <chord/>
        <pitch><step>E</step><alter>-1</alter><octave>4</octave></pitch>
        <duration>2</duration>
        <staff>1</staff>
      </note>
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>2</duration>
        <staff>1</staff>
        <tie type="stop"/>
      </note>
      <backup><duration>4</duration></backup>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>4</duration>
        <staff>2</staff>
      </note>
    </measure>
  </part>
</score-partwise>`;

    const notes = parseMusicXml(xml);
    expect(notes).toHaveLength(3);
    expect(notes[0]).toMatchObject({
      pitch: 48,
      onset: 0,
      offset: 1,
      hand: "L",
      sources: ["user"],
    });
    // Tied C4 spans 2 + 2 divisions = 2 quarter notes = 1.0 s at 120 bpm.
    expect(notes[1]).toMatchObject({ pitch: 60, onset: 0, offset: 1, hand: "R" });
    // Chord Eb4 starts simultaneously at 0 s and lasts 0.5 s.
    expect(notes[2]).toMatchObject({ pitch: 63, onset: 0, offset: 0.5, hand: "R" });
  });

  it("rejects non-MusicXML text", () => {
    expect(() => parseMusicXml("<html>nope</html>")).toThrow(/MusicXML/);
  });
});
