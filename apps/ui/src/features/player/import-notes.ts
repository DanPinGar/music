import type { Hand, Note } from "@segno/api-client";

const DEFAULT_TEMPO_US = 500_000; // 120 bpm
const MIN_DURATION_S = 0.02;

interface TempoChange {
  readonly tick: number;
  readonly usPerQuarter: number;
}

interface TempoSegment {
  readonly tick: number;
  readonly seconds: number;
  readonly usPerQuarter: number;
}

interface RawMidiNote {
  readonly pitch: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly velocity: number;
  readonly trackIndex: number;
  readonly channel: number;
  readonly trackName: string;
}

interface RawXmlNote {
  readonly pitch: number;
  readonly startTick: number;
  readonly endTick: number;
  readonly hand: Hand | null;
  readonly track: number;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) * 0x1000000 +
    (((bytes[offset + 1] ?? 0) << 16) | ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0))
  );
}

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  const end = Math.min(bytes.length, start + length);
  for (let i = start; i < end; i += 1) {
    out += String.fromCharCode(bytes[i] ?? 0);
  }
  return out;
}

function readVlq(bytes: Uint8Array, start: number, limit: number): { value: number; next: number } {
  let value = 0;
  let pos = start;
  for (let i = 0; i < 4 && pos < limit; i += 1) {
    const byte = bytes[pos++] ?? 0;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) break;
  }
  return { value, next: pos };
}

function handFromTrackName(name: string): Hand | null {
  const lower = name.toLowerCase();
  if (/\b(left|lh|bass|izq|izquierda|mano izquierda)\b/.test(lower)) return "L";
  if (/\b(right|rh|treble|der|derecha|mano derecha)\b/.test(lower)) return "R";
  return null;
}

function buildTempoMap(division: number, tempos: readonly TempoChange[]): TempoSegment[] {
  const segments: TempoSegment[] = [{ tick: 0, seconds: 0, usPerQuarter: DEFAULT_TEMPO_US }];
  for (const change of tempos) {
    const prev = segments[segments.length - 1];
    if (!prev) continue;
    if (change.tick <= prev.tick) {
      segments[segments.length - 1] = {
        tick: prev.tick,
        seconds: prev.seconds,
        usPerQuarter: change.usPerQuarter,
      };
      continue;
    }
    const elapsed = ((change.tick - prev.tick) * prev.usPerQuarter) / (division * 1_000_000);
    segments.push({
      tick: change.tick,
      seconds: prev.seconds + elapsed,
      usPerQuarter: change.usPerQuarter,
    });
  }
  return segments;
}

function ticksToSeconds(tick: number, division: number, segments: readonly TempoSegment[]): number {
  const clamped = Math.max(0, tick);
  let lo = 0;
  let hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((segments[mid]?.tick ?? 0) <= clamped) lo = mid;
    else hi = mid - 1;
  }
  const seg = segments[lo];
  if (!seg) return (clamped * DEFAULT_TEMPO_US) / (division * 1_000_000);
  return seg.seconds + ((clamped - seg.tick) * seg.usPerQuarter) / (division * 1_000_000);
}

/**
 * Parses a Standard MIDI File (`.mid` / `.midi`, Type 0 or 1) into Segno notes with `"user"`
 * source, preserving tempo changes, velocities, and piano left/right hand separation.
 */
export function parseMidiBytes(bytes: Uint8Array): Note[] {
  if (bytes.length < 14 || readAscii(bytes, 0, 4) !== "MThd") {
    throw new Error("Invalid MIDI file: missing MThd header");
  }
  const headerLen = readU32(bytes, 4);
  if (headerLen < 6 || 8 + headerLen > bytes.length) {
    throw new Error("Invalid MIDI file: truncated header");
  }
  const trackCount = readU16(bytes, 10);
  const division = readU16(bytes, 12);
  if ((division & 0x8000) !== 0 || division === 0) {
    throw new Error("Unsupported MIDI time division (SMPTE is not supported)");
  }

  const tempos: TempoChange[] = [];
  const rawNotes: RawMidiNote[] = [];
  let offset = 8 + headerLen;

  for (let t = 0; t < trackCount && offset + 8 <= bytes.length; t += 1) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkLen = readU32(bytes, offset + 4);
    offset += 8;
    const end = Math.min(bytes.length, offset + chunkLen);
    if (chunkId !== "MTrk") {
      offset = end;
      continue;
    }

    let pos = offset;
    let tick = 0;
    let runningStatus = 0;
    let trackName = "";
    // Active notes keyed by `${channel}:${pitch}` as FIFO queues for overlapping notes.
    const active = new Map<string, Array<{ tick: number; velocity: number }>>();

    while (pos < end) {
      const delta = readVlq(bytes, pos, end);
      tick += delta.value;
      pos = delta.next;
      if (pos >= end) break;

      let status = bytes[pos] ?? 0;
      if (status < 0x80) {
        if (runningStatus === 0) break;
        status = runningStatus;
      } else {
        pos += 1;
        if (status < 0xf0) runningStatus = status;
        else if (status < 0xf8) runningStatus = 0;
      }

      if (status === 0xff) {
        if (pos >= end) break;
        const metaType = bytes[pos++] ?? 0;
        const len = readVlq(bytes, pos, end);
        pos = len.next;
        const dataEnd = Math.min(end, pos + len.value);
        if (metaType === 0x03 && trackName === "") {
          trackName = readAscii(bytes, pos, dataEnd - pos).trim();
        } else if (metaType === 0x51 && dataEnd - pos === 3) {
          const us =
            ((bytes[pos] ?? 0) << 16) | ((bytes[pos + 1] ?? 0) << 8) | (bytes[pos + 2] ?? 0);
          if (us > 0) tempos.push({ tick, usPerQuarter: us });
        } else if (metaType === 0x2f) {
          break;
        }
        pos = dataEnd;
      } else if (status === 0xf0 || status === 0xf7) {
        const len = readVlq(bytes, pos, end);
        pos = Math.min(end, len.next + len.value);
      } else if (status >= 0xf1 && status <= 0xfe) {
        // System Common (0xf1–0xf6) and System Real-Time (0xf8–0xfe) messages.
        const skip = status === 0xf2 ? 2 : status === 0xf1 || status === 0xf3 ? 1 : 0;
        pos = Math.min(end, pos + skip);
      } else {
        const kind = status & 0xf0;
        const channel = status & 0x0f;
        const dataBytes = kind === 0xc0 || kind === 0xd0 ? 1 : 2;
        if (pos + dataBytes > end) break;
        const d1 = bytes[pos] ?? 0;
        const d2 = dataBytes === 2 ? (bytes[pos + 1] ?? 0) : 0;
        pos += dataBytes;

        if (kind === 0x90 && d2 > 0) {
          const key = `${channel}:${d1}`;
          const list = active.get(key) ?? [];
          list.push({ tick, velocity: d2 });
          active.set(key, list);
        } else if (kind === 0x80 || (kind === 0x90 && d2 === 0)) {
          const key = `${channel}:${d1}`;
          const list = active.get(key);
          const started = list?.shift();
          if (started) {
            rawNotes.push({
              pitch: d1,
              startTick: started.tick,
              endTick: Math.max(tick, started.tick + 1),
              velocity: started.velocity,
              trackIndex: t,
              channel,
              trackName,
            });
          }
        }
      }
    }

    // Close any lingering Note On events at the end of the track.
    for (const [key, pending] of active) {
      const [chStr, pitchStr] = key.split(":");
      const channel = Number(chStr);
      const pitch = Number(pitchStr);
      for (const started of pending) {
        rawNotes.push({
          pitch,
          startTick: started.tick,
          endTick: Math.max(tick, started.tick + 1),
          velocity: started.velocity,
          trackIndex: t,
          channel,
          trackName,
        });
      }
    }

    offset = end;
  }

  tempos.sort((a, b) => a.tick - b.tick);
  const tempoMap = buildTempoMap(division, tempos);

  // Infer piano hands when track names do not state them explicitly.
  const pitchedTracks = [...new Set(rawNotes.map((n) => n.trackIndex))].sort((a, b) => a - b);
  const usesChannel1 = rawNotes.some((n) => n.channel === 1);

  const notes: Note[] = rawNotes
    .filter((n) => n.pitch >= 0 && n.pitch <= 127)
    .map((n) => {
      const onset = Math.max(0, ticksToSeconds(n.startTick, division, tempoMap));
      const rawOffset = ticksToSeconds(n.endTick, division, tempoMap);
      const offsetSec = Math.max(onset + MIN_DURATION_S, rawOffset);
      let hand: Hand | null = handFromTrackName(n.trackName);
      if (!hand && pitchedTracks.length === 2) {
        hand = n.trackIndex === pitchedTracks[0] ? "R" : "L";
      } else if (!hand && usesChannel1 && (n.channel === 0 || n.channel === 1)) {
        hand = n.channel === 0 ? "R" : "L";
      }
      return {
        id: "",
        pitch: n.pitch,
        onset: roundMs(onset),
        offset: roundMs(offsetSec),
        velocity: Math.min(127, Math.max(1, n.velocity)),
        hand,
        track: n.trackIndex,
        confidence: 1,
        sources: ["user"],
      };
    });

  return finalizeNotes(notes);
}

const STEP_SEMITONES: Record<string, number> = {
  C: 0,
  D: 2,
  E: 4,
  F: 5,
  G: 7,
  A: 9,
  B: 11,
};

function readTagText(block: string, tag: string): string | null {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, "i").exec(block);
  return match?.[1]?.trim() ?? null;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function commonDivisionsOf(xml: string): number {
  let common = 1;
  for (const match of xml.matchAll(/<divisions\b[^>]*>\s*(\d+)\s*<\/divisions>/gi)) {
    const value = Number(match[1]);
    if (!Number.isInteger(value) || value <= 0) continue;
    const next = (common / gcd(common, value)) * value;
    if (Number.isSafeInteger(next) && next <= 1_000_000) common = next;
  }
  return common;
}

/**
 * Parses an uncompressed MusicXML score (`.musicxml` / `.xml`, partwise) into Segno notes
 * with `"user"` source, preserving staff hands (1 = R, 2 = L), chords, ties, and tempo changes.
 */
export function parseMusicXml(xml: string): Note[] {
  const clean = xml.replace(/<!--[\s\S]*?-->/g, "");
  if (!/<score-partwise\b|<part\b/i.test(clean)) {
    throw new Error("Invalid MusicXML file: expected a partwise MusicXML document");
  }

  const commonDivisions = commonDivisionsOf(clean);
  const tempos: TempoChange[] = [];
  const rawNotes: RawXmlNote[] = [];
  const partMatches = clean.matchAll(/<part\b[^>]*>([\s\S]*?)<\/part>/gi);
  let partIndex = 0;

  const tokenPattern =
    /<divisions\b[^>]*>\s*(\d+)\s*<\/divisions>|<sound\b[^>]*\btempo\s*=\s*(?:"([\d.]+)"|'([\d.]+)')[^>]*\/?>|<backup\b[^>]*>([\s\S]*?)<\/backup>|<forward\b[^>]*>([\s\S]*?)<\/forward>|<note\b[^>]*>([\s\S]*?)<\/note>/gi;

  for (const partMatch of partMatches) {
    const partBody = partMatch[1] ?? "";
    let divisions = 1;
    let cursorTick = 0;
    let lastNoteOnsetTick = 0;
    const openTies = new Map<string, number>();

    const toTicks = (dur: number) => Math.round((dur * commonDivisions) / divisions);

    for (const match of partBody.matchAll(tokenPattern)) {
      if (match[1]) {
        const parsed = Number(match[1]);
        if (Number.isInteger(parsed) && parsed > 0) divisions = parsed;
        continue;
      }
      const tempoAttr = match[2] ?? match[3];
      if (tempoAttr) {
        const bpm = Number(tempoAttr);
        if (Number.isFinite(bpm) && bpm > 0) {
          tempos.push({ tick: cursorTick, usPerQuarter: Math.round(60_000_000 / bpm) });
        }
        continue;
      }
      if (match[4]) {
        const dur = Number(readTagText(match[4], "duration") ?? 0);
        if (Number.isFinite(dur) && dur > 0) {
          cursorTick = Math.max(0, cursorTick - toTicks(dur));
        }
        continue;
      }
      if (match[5]) {
        const dur = Number(readTagText(match[5], "duration") ?? 0);
        if (Number.isFinite(dur) && dur > 0) {
          cursorTick += toTicks(dur);
        }
        continue;
      }
      const noteBlock = match[6];
      if (!noteBlock) continue;

      if (/<grace\b/i.test(noteBlock)) continue;
      const isChord = /<chord\b/i.test(noteBlock);
      const isRest = /<rest\b/i.test(noteBlock);
      const durVal = Number(readTagText(noteBlock, "duration") ?? 0);
      const durTicks = Number.isFinite(durVal) && durVal > 0 ? toTicks(durVal) : 0;

      const startTick = isChord ? lastNoteOnsetTick : cursorTick;
      if (!isChord) {
        lastNoteOnsetTick = cursorTick;
        cursorTick += durTicks;
      }
      if (isRest) continue;

      const step = readTagText(noteBlock, "step")?.toUpperCase();
      const octaveStr = readTagText(noteBlock, "octave");
      if (!step || !(step in STEP_SEMITONES) || octaveStr === null) continue;
      const alter = Number(readTagText(noteBlock, "alter") ?? 0);
      const octave = Number(octaveStr);
      const pitch = (octave + 1) * 12 + (STEP_SEMITONES[step] ?? 0) + alter;
      if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) continue;

      const staff = readTagText(noteBlock, "staff");
      const hand: Hand | null = staff === "1" ? "R" : staff === "2" ? "L" : null;
      const tieKey = `${hand ?? ""}:${pitch}`;
      const hasTieStop = /<tie\b[^>]*\btype\s*=\s*(?:"stop"|'stop')/i.test(noteBlock);
      const hasTieStart = /<tie\b[^>]*\btype\s*=\s*(?:"start"|'start')/i.test(noteBlock);
      const endTick = startTick + durTicks;

      if (hasTieStop && openTies.has(tieKey)) {
        const existingIndex = openTies.get(tieKey);
        if (existingIndex !== undefined) {
          const prev = rawNotes[existingIndex];
          if (prev) {
            rawNotes[existingIndex] = { ...prev, endTick: Math.max(prev.endTick, endTick) };
          }
          if (!hasTieStart) openTies.delete(tieKey);
          continue;
        }
      }

      const idx = rawNotes.length;
      rawNotes.push({ pitch, startTick, endTick, hand, track: partIndex });
      if (hasTieStart) openTies.set(tieKey, idx);
    }
    partIndex += 1;
  }

  tempos.sort((a, b) => a.tick - b.tick);
  const tempoMap = buildTempoMap(commonDivisions, tempos);
  const notes: Note[] = rawNotes.map((raw) => {
    const onset = Math.max(0, ticksToSeconds(raw.startTick, commonDivisions, tempoMap));
    const offset = Math.max(
      onset + MIN_DURATION_S,
      ticksToSeconds(raw.endTick, commonDivisions, tempoMap),
    );
    return {
      id: "",
      pitch: raw.pitch,
      onset: roundMs(onset),
      offset: roundMs(offset),
      velocity: 80,
      hand: raw.hand,
      track: raw.track,
      confidence: 1,
      sources: ["user"],
    };
  });

  return finalizeNotes(notes);
}

function roundMs(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

function finalizeNotes(notes: Note[]): Note[] {
  notes.sort((a, b) => a.onset - b.onset || a.pitch - b.pitch);
  return notes.map((note, index) => ({
    ...note,
    id: `n_${String(index + 1).padStart(4, "0")}`,
  }));
}

/** Reads a user-chosen `.mid`, `.midi`, `.musicxml`, or `.xml` file into Segno notes. */
export async function parseNotesFile(file: File): Promise<Note[]> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith(".mid") || lower.endsWith(".midi")) {
    const buffer = await file.arrayBuffer();
    return parseMidiBytes(new Uint8Array(buffer));
  }
  if (lower.endsWith(".musicxml") || lower.endsWith(".xml")) {
    const text = await file.text();
    return parseMusicXml(text);
  }
  throw new Error("Unsupported file type: choose a .mid, .midi, .musicxml, or .xml file");
}

/** Opens the browser/webview file picker for MIDI or MusicXML files; returns `null` when cancelled. */
export function pickNotesFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".mid,.midi,.musicxml,.xml";
    input.style.display = "none";
    let settled = false;
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      if (focusTimer !== null) clearTimeout(focusTimer);
      window.removeEventListener("focus", onFocus);
      input.remove();
      resolve(file);
    };
    // Safari 15 / older WebKitGTK lack the `<input>` "cancel" event: resolve when focus returns
    // to the window without a subsequent "change" event.
    const onFocus = () => {
      if (focusTimer !== null) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        finish(input.files?.[0] ?? null);
      }, 300);
    };
    input.addEventListener("change", () => finish(input.files?.[0] ?? null));
    input.addEventListener("cancel", () => finish(null));
    window.addEventListener("focus", onFocus);
    document.body.append(input);
    input.click();
  });
}
