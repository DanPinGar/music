import { useTranslation } from "react-i18next";
import { Accidental, CLEF_FONT, Flat, Sharp, SPACE, STEPS } from "@/features/library/key-signature";
import { type KeyInfo, type Letter, noteName } from "@/features/library/musical-keys";
import { cn } from "@/lib/utils";
import type { Hands } from "./scale-player";
import { accidentalsOf, type Scale } from "./scales";

const LETTERS: readonly Letter[] = ["C", "D", "E", "F", "G", "A", "B"];
/** The staff's bottom line (E4), and the rows of fingers above and below it. */
const BOTTOM = 58;
const RIGHT_ROW = 11;
const LEFT_ROW = 79;
const NAME_ROW = 91;
const HEIGHT = 97;
const SIGNATURE_X = 28;
const SIGNATURE_GAP = 7;
const NOTE_GAP = 21;
const ACCIDENTAL_GAP = 8;

/** Half spaces above the bottom line of the treble staff. */
function stepOf(letter: Letter, octave: number): number {
  return LETTERS.indexOf(letter) + 7 * octave - (2 + 7 * 4);
}

const yOf = (step: number) => BOTTOM - (step * SPACE) / 2;

/** The ledger lines a note at `step` stands on or between. */
function ledgers(step: number): number[] {
  const lines: number[] = [];
  for (let line = -2; line >= step; line -= 2) lines.push(line);
  for (let line = 10; line <= step; line += 2) lines.push(line);
  return lines;
}

/**
 * A scale on the treble staff with its key signature, one octave up and back down, as Hanon
 * writes his: the right hand's fingers over the notes, the left hand's under them, and the
 * note names below. `step` lights the note sounding; the hand left out of playback is dimmed.
 */
export function ScaleStaff({
  scale,
  info,
  step,
  hands,
  label,
  className,
}: {
  scale: Scale;
  info: KeyInfo;
  step: number | null;
  hands: Hands;
  /** What it shows, for screen readers and as its tooltip. */
  label: string;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const signs = accidentalsOf(scale.notes, info);
  const kind = info.signature > 0 ? "sharp" : "flat";
  const count = Math.min(Math.abs(info.signature), 7);
  let x = Math.max(SIGNATURE_X + count * SIGNATURE_GAP + 10, 40);
  const placed = scale.notes.map((note, index) => {
    const sign = signs[index] ?? null;
    if (sign !== null) x += ACCIDENTAL_GAP;
    const at = x;
    x += NOTE_GAP;
    return { note, index, sign, x: at, step: stepOf(note.pitch.letter, note.octave) };
  });
  const width = x - NOTE_GAP + 12;
  const scaleFactor = 1.5;
  const dim = (hand: "right" | "left") => hands !== "both" && hands !== hand && "opacity-35";

  return (
    <svg
      viewBox={`0 0 ${width} ${HEIGHT}`}
      style={{ maxWidth: width * scaleFactor }}
      className={cn("h-auto w-full shrink-0 text-foreground", className)}
      role="img"
      data-testid="scale-staff"
      data-step={step ?? -1}
    >
      <title>{label}</title>
      <g stroke="currentColor">
        {[0, 1, 2, 3, 4].map((line) => (
          <line
            key={line}
            x1={0}
            x2={width}
            y1={BOTTOM - line * SPACE}
            y2={BOTTOM - line * SPACE}
            strokeWidth={0.6}
          />
        ))}
      </g>
      <text
        x={2}
        y={BOTTOM - 2.9 * SPACE}
        fontSize={SPACE * 6.4}
        dominantBaseline="central"
        fill="currentColor"
        fontFamily={CLEF_FONT}
      >
        𝄞
      </text>
      <g stroke="currentColor" fill="none">
        {STEPS[kind].slice(0, count).map((at, index) => {
          const sx = SIGNATURE_X + index * SIGNATURE_GAP;
          const sy = yOf(at);
          return kind === "sharp" ? (
            <Sharp key={at} x={sx} y={sy} />
          ) : (
            <Flat key={at} x={sx} y={sy} />
          );
        })}
      </g>
      <g fontSize={6.5} className="fill-muted-foreground">
        <text x={0} y={RIGHT_ROW} dominantBaseline="central" className={cn(dim("right"))}>
          {t("scales.rightShort")}
        </text>
        <text x={0} y={LEFT_ROW} dominantBaseline="central" className={cn(dim("left"))}>
          {t("scales.leftShort")}
        </text>
      </g>
      {placed.map(({ note, index, sign, x: nx, step: ns }) => {
        const y = yOf(ns);
        const current = index === step;
        return (
          <g
            key={index}
            className={current ? "text-sky-300" : undefined}
            data-testid="scale-note"
            data-index={index}
            data-midi={note.midi}
          >
            {current && (
              <rect
                x={nx - NOTE_GAP / 2 + 1}
                y={2}
                width={NOTE_GAP - 2}
                height={HEIGHT - 4}
                rx={3}
                className="fill-sky-400/15"
              />
            )}
            <g stroke="currentColor" className="text-foreground">
              {ledgers(ns).map((line) => (
                <line
                  key={line}
                  x1={nx - 5.5}
                  x2={nx + 5.5}
                  y1={yOf(line)}
                  y2={yOf(line)}
                  strokeWidth={0.6}
                />
              ))}
            </g>
            {sign !== null && (
              <g stroke="currentColor" fill="none">
                <Accidental alter={sign} x={nx - 7.5} y={y} />
              </g>
            )}
            <ellipse
              cx={nx}
              cy={y}
              rx={3.7}
              ry={2.6}
              transform={`rotate(-20 ${nx} ${y})`}
              fill="currentColor"
            />
            <text
              x={nx}
              y={RIGHT_ROW}
              fontSize={8.5}
              textAnchor="middle"
              dominantBaseline="central"
              fill="currentColor"
              fontWeight={current ? 700 : 500}
              className={cn(dim("right"))}
            >
              {note.right}
            </text>
            <text
              x={nx}
              y={LEFT_ROW}
              fontSize={8.5}
              textAnchor="middle"
              dominantBaseline="central"
              fill="currentColor"
              fontWeight={current ? 700 : 500}
              className={cn(dim("left"))}
            >
              {note.left}
            </text>
            <text
              x={nx}
              y={NAME_ROW}
              fontSize={6.5}
              textAnchor="middle"
              dominantBaseline="central"
              className={current ? "fill-sky-300" : "fill-muted-foreground"}
            >
              {noteName(note.pitch, i18n.language)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
