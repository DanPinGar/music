import { cn } from "@/lib/utils";

/** Staff line spacing, in the drawing's units. */
const SPACE = 6;
/** Where each sharp and each flat of a signature sits on the treble staff, in order, in steps
 * (half spaces) above its bottom line; on the bass staff each sits two steps lower. */
const STEPS = { sharp: [8, 5, 9, 6, 3, 7, 4], flat: [4, 7, 3, 6, 2, 5, 1] } as const;
const TREBLE_BOTTOM = 6 * SPACE;
const BASS_BOTTOM = TREBLE_BOTTOM + 7 * SPACE;
const FIRST_X = 30;
const GAP = 8;

/**
 * A key signature drawn on a grand staff (treble and bass clefs), as a score shows it at the
 * start of each line: `signature` sharps, or flats when negative. `scale` sizes it (1: a staff
 * space of 6 pixels).
 */
export function KeySignature({
  signature,
  label,
  scale = 1.5,
  className,
}: {
  signature: number;
  /** What it shows, for screen readers and as its tooltip. */
  label: string;
  scale?: number;
  className?: string;
}) {
  const kind = signature > 0 ? "sharp" : "flat";
  const count = Math.min(Math.abs(signature), 7);
  const width = FIRST_X + Math.max(count, 1) * GAP + 6;
  const height = BASS_BOTTOM + 2 * SPACE;
  const staff = (bottom: number) =>
    [0, 1, 2, 3, 4].map((line) => (
      <line
        key={`${bottom}-${line}`}
        x1={0}
        x2={width}
        y1={bottom - line * SPACE}
        y2={bottom - line * SPACE}
        strokeWidth={0.6}
      />
    ));
  const signs = [TREBLE_BOTTOM, BASS_BOTTOM].flatMap((bottom) =>
    STEPS[kind].slice(0, count).map((step, index) => {
      const x = FIRST_X + index * GAP;
      const y = bottom - ((bottom === BASS_BOTTOM ? step - 2 : step) * SPACE) / 2;
      return kind === "sharp" ? (
        <Sharp key={`${bottom}-${step}`} x={x} y={y} />
      ) : (
        <Flat key={`${bottom}-${step}`} x={x} y={y} />
      );
    }),
  );
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width * scale}
      height={height * scale}
      className={cn("shrink-0 text-foreground", className)}
      role="img"
      data-testid="key-signature"
      data-signature={signature}
    >
      <title>{label}</title>
      <g stroke="currentColor">
        {staff(TREBLE_BOTTOM)}
        {staff(BASS_BOTTOM)}
        <line x1={0.3} x2={0.3} y1={TREBLE_BOTTOM - 4 * SPACE} y2={BASS_BOTTOM} strokeWidth={0.6} />
      </g>
      <g fill="currentColor" fontFamily="'Segoe UI Symbol', 'Noto Music', serif">
        <text
          x={2}
          y={TREBLE_BOTTOM - 2.9 * SPACE}
          fontSize={SPACE * 6.4}
          dominantBaseline="central"
        >
          𝄞
        </text>
        <text x={3} y={BASS_BOTTOM - 2.6 * SPACE} fontSize={SPACE * 4.3} dominantBaseline="central">
          𝄢
        </text>
      </g>
      <g stroke="currentColor" fill="none">
        {signs}
      </g>
    </svg>
  );
}

function Sharp({ x, y }: { x: number; y: number }) {
  const reach = SPACE * 1.35;
  const bar = SPACE * 0.42;
  return (
    <g>
      <line x1={x - 1.4} x2={x - 1.4} y1={y - reach + 0.8} y2={y + reach} strokeWidth={0.8} />
      <line x1={x + 1.4} x2={x + 1.4} y1={y - reach} y2={y + reach - 0.8} strokeWidth={0.8} />
      <line x1={x - 3} x2={x + 3} y1={y - bar + 0.9} y2={y - bar - 0.9} strokeWidth={1.6} />
      <line x1={x - 3} x2={x + 3} y1={y + bar + 0.9} y2={y + bar - 0.9} strokeWidth={1.6} />
    </g>
  );
}

function Flat({ x, y }: { x: number; y: number }) {
  const left = x - 2;
  const bottom = y + SPACE * 0.5;
  return (
    <g>
      <line x1={left} x2={left} y1={y - SPACE * 2} y2={bottom} strokeWidth={0.9} />
      <path
        d={`M ${left} ${y - SPACE * 0.15} C ${left + 2.2} ${y - SPACE * 0.75}, ${left + 5.4} ${y - SPACE * 0.4}, ${left} ${bottom}`}
        strokeWidth={1.3}
      />
    </g>
  );
}
