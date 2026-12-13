import type { Hand, Note } from "@segno/api-client";

const DEFAULT_TEMPO_US = 500_000; // 120 bpm
const MIN_DURATION_S = 0.02;

interface TempoChange {
  readonly tick: number;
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

function ticksToSeconds(tick: number, division: number, tempos: readonly TempoChange[]): number {
  let seconds = 0;
  let lastTick = 0;
  let usPerQuarter = DEFAULT_TEMPO_US;
  for (const change of tempos) {
    if (change.tick >= tick) break;
    seconds += ((change.tick - lastTick) * usPerQuarter) / (division * 1_000_000);
    lastTick = change.tick;
    usPerQuarter = change.usPerQuarter;
  }
  seconds += ((tick - lastTick) * usPerQuarter) / (division * 1_000_000);
  return seconds;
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

  // Infer piano hands when track names do not state them explicitly.
  const pitchedTracks = [...new Set(rawNotes.map((n) => n.trackIndex))].sort((a, b) => a - b);
  const usesChannel1 = rawNotes.some((n) => n.channel === 1);

  const notes: Note[] = rawNotes
    .filter((n) => n.pitch >= 0 && n.pitch <= 127)
    .map((n) => {
      const onset = Math.max(0, ticksToSeconds(n.startTick, division, tempos));
      const rawOffset = ticksToSeconds(n.endTick, division, tempos);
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
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`).exec(block);
  return match?.[1]?.trim() ?? null;
}

/**
 * Parses an uncompressed MusicXML score (`.musicxml` / `.xml`, partwise) into Segno notes
 * with `"user"` source, preserving staff hands (1 = R, 2 = L), chords, ties, and tempo changes.
 */
export function parseMusicXml(xml: string): Note[] {
  if (!/<score-partwise\b|<part\b/i.test(xml)) {
    throw new Error("Invalid MusicXML file: expected a partwise MusicXML document");
  }

  const notes: Note[] = [];
  const partMatches = xml.matchAll(/<part\b[^>]*>([\s\S]*?)<\/part>/gi);
  let partIndex = 0;

  for (const partMatch of partMatches) {
    const partBody = partMatch[1] ?? "";
    let divisions = 1;
    let secondsPerQuarter = 0.5; // 120 bpm default
    let cursorSec = 0;
    let lastNoteOnsetSec = 0;
    const openTies = new Map<string, number>();

    const tokenPattern =
      /<divisions>(\d+)<\/divisions>|<sound\b[^>]*\btempo="([\d.]+)"[^>]*\/?>|<backup>([\s\S]*?)<\/backup>|<forward>([\s\S]*?)<\/forward>|<note\b[^>]*>([\s\S]*?)<\/note>/gi;

    for (const match of partBody.matchAll(tokenPattern)) {
      if (match[1]) {
        const parsed = Number(match[1]);
        if (parsed > 0) divisions = parsed;
        continue;
      }
      if (match[2]) {
        const bpm = Number(match[2]);
        if (bpm > 0) secondsPerQuarter = 60 / bpm;
        continue;
      }
      if (match[3]) {
        const dur = Number(readTagText(match[3], "duration") ?? 0);
        if (dur > 0) cursorSec = Math.max(0, cursorSec - (dur / divisions) * secondsPerQuarter);
        continue;
      }
      if (match[4]) {
        const dur = Number(readTagText(match[4], "duration") ?? 0);
        if (dur > 0) cursorSec += (dur / divisions) * secondsPerQuarter;
        continue;
      }
      const noteBlock = match[5];
      if (!noteBlock) continue;

      if (/<grace\b/i.test(noteBlock)) continue;
      const isChord = /<chord\b/i.test(noteBlock);
      const isRest = /<rest\b/i.test(noteBlock);
      const durVal = Number(readTagText(noteBlock, "duration") ?? 0);
      const durationSec = durVal > 0 ? (durVal / divisions) * secondsPerQuarter : 0;

      const onset = isChord ? lastNoteOnsetSec : cursorSec;
      if (!isChord) {
        lastNoteOnsetSec = cursorSec;
        cursorSec += durationSec;
      }
      if (isRest) continue;

      const step = readTagText(noteBlock, "step")?.toUpperCase();
      const octaveStr = readTagText(noteBlock, "octave");
      if (!step || !(step in STEP_SEMITONES) || octaveStr === null) continue;
      const alter = Number(readTagText(noteBlock, "alter") ?? 0);
      const octave = Number(octaveStr);
      const pitch = (octave + 1) * 12 + (STEP_SEMITONES[step] ?? 0) + alter;
      if (pitch < 0 || pitch > 127) continue;

      const staff = readTagText(noteBlock, "staff");
      const hand: Hand | null = staff === "1" ? "R" : staff === "2" ? "L" : null;
      const tieKey = `${hand ?? ""}:${pitch}`;
      const hasTieStop = /<tie\b[^>]*\btype="stop"/i.test(noteBlock);
      const hasTieStart = /<tie\b[^>]*\btype="start"/i.test(noteBlock);
      const endSec = Math.max(onset + MIN_DURATION_S, onset + durationSec);

      if (hasTieStop && openTies.has(tieKey)) {
        const existingIndex = openTies.get(tieKey);
        if (existingIndex !== undefined) {
          const prev = notes[existingIndex];
          if (prev) {
            notes[existingIndex] = { ...prev, offset: roundMs(Math.max(prev.offset, endSec)) };
          }
          if (!hasTieStart) openTies.delete(tieKey);
          continue;
        }
      }

      const idx = notes.length;
      notes.push({
        id: "",
        pitch,
        onset: roundMs(onset),
        offset: roundMs(endSec),
        velocity: 80,
        hand,
        track: partIndex,
        confidence: 1,
        sources: ["user"],
      });
      if (hasTieStart) openTies.set(tieKey, idx);
    }
    partIndex += 1;
  }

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
    const cleanup = () => input.remove();
    input.addEventListener("change", () => {
      const chosen = input.files?.[0] ?? null;
      cleanup();
      resolve(chosen);
    });
    input.addEventListener("cancel", () => {
      cleanup();
      resolve(null);
    });
    document.body.append(input);
    input.click();
  });
}
