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

  it("skips System Common and System Real-Time bytes (0xf1–0xfe) without corrupting offsets", () => {
    const track = makeTrack([
      // MIDI Time Code (0xf1 + 1 byte), Song Position Pointer (0xf2 + 2 bytes),
      // Song Select (0xf3 + 1 byte), Tune Request (0xf6 + 0 bytes), Timing Clock (0xf8 + 0 bytes),
      // Active Sensing (0xfe + 0 bytes) interspersed with notes.
      { delta: 0, bytes: [0xf1, 0x10] },
      { delta: 0, bytes: [0xf2, 0x01, 0x02] },
      { delta: 0, bytes: [0xf3, 0x05] },
      { delta: 0, bytes: [0xf6] },
      { delta: 0, bytes: [0x90, 60, 100] },
      { delta: 240, bytes: [0xf8] },
      { delta: 240, bytes: [0xfe] },
      { delta: 0, bytes: [60, 0] }, // Running status still intact across 0xf8/0xfe!
      { delta: 0, bytes: [0x90, 64, 90] },
      { delta: 480, bytes: [0x80, 64, 0] },
    ]);

    const notes = parseMidiBytes(makeSmf(480, [track]));
    expect(notes).toHaveLength(2);
    expect(notes[0]).toMatchObject({ pitch: 60, onset: 0, offset: 0.5, velocity: 100 });
    expect(notes[1]).toMatchObject({ pitch: 64, onset: 0.5, offset: 1, velocity: 90 });
  });

  it("handles many tempo changes accurately via binary-searched tempo segments", () => {
    const events: Array<{ delta: number; bytes: number[] }> = [];
    // 100 tempo changes alternating 120 bpm (0.5 s/q) and 60 bpm (1.0 s/q), 1 quarter each.
    for (let i = 0; i < 100; i++) {
      const us = i % 2 === 0 ? 500_000 : 1_000_000;
      events.push({
        delta: i === 0 ? 0 : 480,
        bytes: [0xff, 0x51, 0x03, (us >> 16) & 0xff, (us >> 8) & 0xff, us & 0xff],
      });
    }
    const noteTrack = makeTrack([
      // Note starting at quarter 10 (5*0.5 + 5*1.0 = 7.5 s), ending at quarter 11 (+0.5 s = 8.0 s).
      { delta: 10 * 480, bytes: [0x90, 62, 80] },
      { delta: 480, bytes: [0x80, 62, 0] },
    ]);
    const notes = parseMidiBytes(makeSmf(480, [makeTrack(events), noteTrack]));
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ pitch: 62, onset: 7.5, offset: 8 });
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

  it("keeps staves synchronized across mid-measure tempo changes and backup/forward", () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part id='P1'>
    <measure number='1'>
      <attributes><divisions id='d1'>2</divisions></attributes>
      <direction><sound tempo='120'/></direction>
      <!-- Commented out note should be ignored:
      <note><pitch><step>A</step><octave>5</octave></pitch><duration>2</duration></note>
      -->
      <note>
        <pitch><step>C</step><octave>4</octave></pitch>
        <duration>4</duration>
        <staff>1</staff>
      </note>
      <direction><sound tempo='60'/></direction>
      <note>
        <pitch><step>E</step><octave>4</octave></pitch>
        <duration>4</duration>
        <staff>1</staff>
      </note>
      <backup id='b1'><duration>8</duration></backup>
      <note>
        <pitch><step>C</step><octave>3</octave></pitch>
        <duration>8</duration>
        <staff>2</staff>
        <tie type='start'/>
      </note>
      <forward id='f1'><duration>0</duration></forward>
      <note>
        <pitch><step>G</step><octave>bad</octave></pitch>
        <duration>2</duration>
      </note>
      <note>
        <pitch><step>G</step><alter>0.5</alter><octave>4</octave></pitch>
        <duration>2</duration>
      </note>
    </measure>
  </part>
</score-partwise>`;

    const notes = parseMusicXml(xml);
    expect(notes).toHaveLength(3);
    // Staff 2 whole note spans 2 quarters at 120 bpm (1s) + 2 quarters at 60 bpm (2s) = 3.0 s.
    expect(notes[0]).toMatchObject({ pitch: 48, onset: 0, offset: 3, hand: "L" });
    // Staff 1 first half note: 0..1 s at 120 bpm.
    expect(notes[1]).toMatchObject({ pitch: 60, onset: 0, offset: 1, hand: "R" });
    // Staff 1 second half note: 1..3 s at 60 bpm.
    expect(notes[2]).toMatchObject({ pitch: 64, onset: 1, offset: 3, hand: "R" });
  });

  it("rejects non-MusicXML text", () => {
    expect(() => parseMusicXml("<html>nope</html>")).toThrow(/MusicXML/);
  });
});
