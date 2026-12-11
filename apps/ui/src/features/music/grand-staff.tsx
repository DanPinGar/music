import { useTranslation } from "react-i18next";
import { chordSymbol } from "@/features/harmony/notation";
import { RomanNumeral } from "@/features/harmony/roman-numeral";
import { Accidental, CLEF_FONT, Flat, Sharp, SPACE, STEPS } from "@/features/library/key-signature";
import { keyInfo, type Letter, noteName } from "@/features/library/musical-keys";
import { cn } from "@/lib/utils";
import type { Example, ExampleNote } from "./example";
import { LETTERS } from "./theory";

export type Staves = "auto" | "treble" | "bass" | "grand";

/** The treble staff's bottom line (E4) and the bass staff's (G2), as the library draws them. */
const TREBLE_BOTTOM = 0;
const BASS_BOTTOM = TREBLE_BOTTOM + 7 * SPACE;
const HALF = SPACE / 2;
const SIGNATURE_X = 28;
const SIGNATURE_GAP = 7;
const ACCIDENTAL_GAP = 7;
const DISPLACED = 7.2;
const ROW = 12;

type Staff = "treble" | "bass";

/** Half spaces above the bottom line of a staff. */
function stepOf(note: ExampleNote, staff: Staff): number {
  const index = LETTERS.indexOf(note.note.pitch.letter) + 7 * note.note.octave;
  return staff === "treble" ? index - (2 + 7 * 4) : index - (4 + 7 * 2);
}

function yOf(step: number, staff: Staff): number {
  return (staff === "treble" ? TREBLE_BOTTOM : BASS_BOTTOM) - step * HALF;
}

/** The ledger lines a note at `step` stands on or between. */
function ledgers(step: number): number[] {
  const lines: number[] = [];
  for (let line = -2; line >= step; line -= 2) lines.push(line);
  for (let line = 10; line <= step; line += 2) lines.push(line);
  return lines;
}

interface Placed {
  readonly note: ExampleNote;
  readonly staff: Staff;
  readonly step: number;
  readonly x: number;
  readonly y: number;
  readonly sign: number | null;
  readonly signX: number;
  readonly column: number;
}

/**
 * A short example on a grand staff (or the treble or bass staff alone): its key signature,
 * notes with their accidentals as a score writes them (holding to the end of the bar), ties,
 * the notes it points out in amber with their labels, its chord symbols above and Roman numerals
 * below. Notes from middle C up go on the treble staff. `step` lights the column sounding.
 */
export function GrandStaff({
  example,
  musicalKey,
  step = null,
  staves = "auto",
  labels,
  names = false,
  label,
  markText = (mark) => mark,
  scale = 1.4,
  className,
}: {
  example: Example;
  /** The key whose signature it shows, if any. */
  musicalKey?: string | null;
  step?: number | null;
  staves?: Staves;
  /** Text under each column, in order (an interval's name, a figure…). */
  labels?: readonly (string | null)[];
  /** Write each note's name under the staff. */
  names?: boolean;
  /** What it shows, for screen readers and as its tooltip. */
  label: string;
  /** The text over a note pointed out, from its label ("p" → "NP"). */
  markText?: (mark: string) => string;
  scale?: number;
  className?: string;
}) {
  const { i18n } = useTranslation();
  const info = keyInfo(musicalKey ?? null);
  const signature = info?.signature ?? 0;
  const allNotes = example.columns.flatMap((column) => column.notes);
  const shown: Staves =
    staves !== "auto"
      ? staves
      : allNotes.every((note) => note.midi >= 60)
        ? "treble"
        : allNotes.every((note) => note.midi < 60)
          ? "bass"
          : "grand";
  const staffOf = (note: ExampleNote): Staff =>
    shown === "grand"
      ? note.midi >= 60
        ? "treble"
        : "bass"
      : shown === "bass"
        ? "bass"
        : "treble";
  const staffList: Staff[] =
    shown === "grand" ? ["treble", "bass"] : [shown === "bass" ? "bass" : "treble"];

  // Accidentals: the signature holds for every note; a sign holds to the end of its bar.
  const signed = (letter: Letter) =>
    info?.scale.find((pitch) => pitch.letter === letter)?.alter ?? 0;
  const kind = signature > 0 ? "sharp" : "flat";
  const count = Math.min(Math.abs(signature), 7);
  let x = Math.max(SIGNATURE_X + count * SIGNATURE_GAP + 12, 40);
  const hasLabels = example.columns.some((column) => column.numeral || column.symbol) || !!labels;
  const placed: Placed[] = [];
  const columnX: number[] = [];
  const barLines: number[] = [];
  let held = new Map<string, number>();
  let bar = 0;
  for (const [index, column] of example.columns.entries()) {
    if (column.bar !== bar) {
      bar = column.bar;
      held = new Map();
      barLines.push(x - 6);
      x += 6;
    }
    const notes = column.notes.map((note) => {
      const staff = staffOf(note);
      const step = stepOf(note, staff);
      let sign: number | null = null;
      if (!note.tied) {
        const place = `${note.note.pitch.letter}${note.note.octave}`;
        const current = held.get(place) ?? signed(note.note.pitch.letter);
        if (current !== note.note.pitch.alter) sign = note.note.pitch.alter;
        held.set(place, note.note.pitch.alter);
      }
      return { note, staff, step, sign, y: yOf(step, staff) };
    });
    // Accidentals of one chord step left wherever they would touch.
    const slots: { y: number }[][] = [];
    const signSlot = new Map<(typeof notes)[number], number>();
    for (const item of [...notes].filter((n) => n.sign !== null).sort((a, b) => a.y - b.y)) {
      let slot = 0;
      while (slots[slot]?.some((other) => Math.abs(other.y - item.y) < 2.6 * SPACE)) slot++;
      const slotted = slots[slot] ?? [];
      slots[slot] = slotted;
      slotted.push(item);
      signSlot.set(item, slot);
    }
    if (slots.length > 0) x += 8 + (slots.length - 1) * ACCIDENTAL_GAP;
    // A second in a chord puts its upper note beside the lower one.
    const displaced = new Set<(typeof notes)[number]>();
    for (const staff of ["treble", "bass"] as const) {
      const onStaff = notes.filter((item) => item.staff === staff).sort((a, b) => a.step - b.step);
      onStaff.forEach((item, i) => {
        const below = onStaff[i - 1];
        if (below && item.step - below.step === 1 && !displaced.has(below)) displaced.add(item);
      });
    }
    columnX.push(x);
    for (const item of notes) {
      const slot = signSlot.get(item) ?? 0;
      placed.push({
        ...item,
        x: x + (displaced.has(item) ? DISPLACED : 0),
        signX: x - 8 - slot * ACCIDENTAL_GAP,
        column: index,
      });
    }
    const gap = 16 + 10 * Math.min(column.beats, 3) + (displaced.size > 0 ? 6 : 0);
    x += Math.max(gap, hasLabels ? 30 : 0);
  }
  const width = x - 6;

  // How far up and down the drawing reaches.
  const staffTop = yOf(8, staffList[0] ?? "treble");
  const staffBottom = yOf(0, staffList.at(-1) ?? "treble");
  const noteYs = placed.map((item) => item.y);
  const markTop = placed.filter((item) => item.note.mark).map((item) => item.y - 13);
  const top = Math.min(staffTop - 4, ...noteYs.map((y) => y - 6), ...markTop);
  const bottom = Math.max(staffBottom + 4, ...noteYs.map((y) => y + 6));
  const hasSymbols = example.columns.some((column) => column.symbol);
  const hasNumerals = example.columns.some((column) => column.numeral);
  const symbolRow = top - 6;
  let row = bottom + 6;
  const numeralRow = hasNumerals ? row : null;
  if (hasNumerals) row += ROW + 2;
  const labelRow = labels ? row : null;
  if (labels) row += ROW;
  const nameRow = names ? row : null;
  if (names) row += ROW;
  const viewTop = (hasSymbols ? symbolRow - 8 : top) - 2;
  const viewBottom = row - 2;
  const height = viewBottom - viewTop;

  const signatureOn = (staff: Staff) =>
    STEPS[kind].slice(0, count).map((at, index) => {
      const sx = SIGNATURE_X + index * SIGNATURE_GAP;
      const sy = yOf(staff === "bass" ? at - 2 : at, staff);
      return kind === "sharp" ? (
        <Sharp key={`${staff}${at}`} x={sx} y={sy} />
      ) : (
        <Flat key={`${staff}${at}`} x={sx} y={sy} />
      );
    });

  return (
    <svg
      viewBox={`0 ${viewTop} ${width} ${height}`}
      style={{ maxWidth: width * scale }}
      className={cn("h-auto w-full text-foreground", className)}
      role="img"
      data-testid="grand-staff"
      data-step={step ?? -1}
      data-columns={example.columns.length}
    >
      <title>{label}</title>
      {step !== null && columnX[step] !== undefined && (
        <rect
          x={(columnX[step] ?? 0) - 11}
          y={viewTop + 1}
          width={22}
          height={height - 2}
          rx={3}
          className="fill-sky-400/15"
        />
      )}
      <g stroke="currentColor">
        {staffList.flatMap((staff) =>
          [0, 2, 4, 6, 8].map((line) => (
            <line
              key={`${staff}${line}`}
              x1={0}
              x2={width}
              y1={yOf(line, staff)}
              y2={yOf(line, staff)}
              strokeWidth={0.6}
            />
          )),
        )}
        {shown === "grand" && (
          <line x1={0.3} x2={0.3} y1={yOf(8, "treble")} y2={yOf(0, "bass")} strokeWidth={0.6} />
        )}
        {[...barLines, width - 0.4].map((bx) => (
          <line
            key={bx}
            x1={bx}
            x2={bx}
            y1={staffTop}
            y2={staffBottom}
            strokeWidth={bx === width - 0.4 ? 0.9 : 0.6}
          />
        ))}
      </g>
      <g fill="currentColor" fontFamily={CLEF_FONT}>
        {staffList.includes("treble") && (
          <text
            x={2}
            y={TREBLE_BOTTOM - 2.9 * SPACE}
            fontSize={SPACE * 6.4}
            dominantBaseline="central"
          >
            𝄞
          </text>
        )}
        {staffList.includes("bass") && (
          <text
            x={3}
            y={BASS_BOTTOM - 2.6 * SPACE}
            fontSize={SPACE * 4.3}
            dominantBaseline="central"
          >
            𝄢
          </text>
        )}
      </g>
      <g stroke="currentColor" fill="none">
        {staffList.flatMap(signatureOn)}
      </g>
      {placed.map((item, index) => {
        const lit = step === item.column && !item.note.tied;
        const marked = item.note.mark !== null;
        const tone = lit ? "text-sky-300" : marked ? "text-amber-300" : undefined;
        const hollow = item.note.beats >= 2;
        return (
          <g
            // Notes never reorder while shown.
            // biome-ignore lint/suspicious/noArrayIndexKey: two voices may share a pitch
            key={index}
            className={tone}
            data-testid="staff-note"
            data-column={item.column}
            data-midi={item.note.midi}
            data-mark={item.note.mark ?? undefined}
          >
            <g stroke="currentColor" className="text-foreground">
              {ledgers(item.step).map((line) => (
                <line
                  key={line}
                  x1={item.x - 5.5}
                  x2={item.x + 5.5}
                  y1={yOf(line, item.staff)}
                  y2={yOf(line, item.staff)}
                  strokeWidth={0.6}
                />
              ))}
            </g>
            {item.sign !== null && (
              <g stroke="currentColor" fill="none">
                <Accidental alter={item.sign} x={item.signX} y={item.y} />
              </g>
            )}
            <ellipse
              cx={item.x}
              cy={item.y}
              rx={hollow ? 3.5 : 3.7}
              ry={hollow ? 2.4 : 2.6}
              transform={`rotate(-20 ${item.x} ${item.y})`}
              fill={hollow ? "none" : "currentColor"}
              stroke={hollow ? "currentColor" : "none"}
              strokeWidth={1.2}
            />
            {item.note.tie && <Tie from={item} placed={placed} />}
            {marked && item.note.mark && (
              <text
                x={item.x}
                y={item.y - 9}
                fontSize={6.5}
                textAnchor="middle"
                fill="currentColor"
                fontWeight={600}
              >
                {markText(item.note.mark)}
              </text>
            )}
          </g>
        );
      })}
      {example.columns.map((column, index) => {
        const cx = columnX[index] ?? 0;
        const lit = step === index;
        const single = column.notes.length === 1 ? column.notes[0] : undefined;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: columns never reorder
          <g key={index} className={lit ? "text-sky-300" : undefined}>
            {column.symbol && (
              <text
                x={cx}
                y={symbolRow}
                fontSize={8}
                textAnchor="middle"
                fill="currentColor"
                fontWeight={500}
              >
                {chordSymbol(column.symbol)}
              </text>
            )}
            {column.numeral && numeralRow !== null && (
              <foreignObject x={cx - 30} y={numeralRow - 1} width={60} height={ROW + 2}>
                <div className="flex justify-center text-[9.5px] leading-none text-current">
                  <RomanNumeral numeral={column.numeral} />
                </div>
              </foreignObject>
            )}
            {labels?.[index] && labelRow !== null && (
              <text
                x={cx}
                y={labelRow + 6}
                fontSize={7}
                textAnchor="middle"
                className={lit ? "fill-sky-300" : "fill-muted-foreground"}
              >
                {labels[index]}
              </text>
            )}
            {names && single && nameRow !== null && (
              <text
                x={cx}
                y={nameRow + 6}
                fontSize={7}
                textAnchor="middle"
                className={lit ? "fill-sky-300" : "fill-muted-foreground"}
              >
                {noteName(single.note.pitch, i18n.language)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** The arc from a tied note to the note it holds into. */
function Tie({ from, placed }: { from: Placed; placed: readonly Placed[] }) {
  const to = placed.find(
    (item) => item.column > from.column && item.note.tied && item.note.midi === from.note.midi,
  );
  if (!to) return null;
  const up = from.step >= 4;
  const y = from.y + (up ? -3.5 : 3.5);
  const bend = up ? -4 : 4;
  return (
    <path
      d={`M ${from.x + 3} ${y} Q ${(from.x + to.x) / 2} ${y + bend * 1.6} ${to.x - 3} ${y}`}
      stroke="currentColor"
      strokeWidth={0.9}
      fill="none"
    />
  );
}
