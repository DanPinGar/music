import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { parseNumeral } from "./notation";

const SPECIAL = ["N", "It", "Fr", "Ger", "Cad"] as const;
type Special = (typeof SPECIAL)[number];

function isSpecial(base: string): base is Special {
  return (SPECIAL as readonly string[]).includes(base);
}

/**
 * A Roman numeral as printed in harmony books: "V65/V" with the 6 over the 5, "viio7" with its
 * °, "bVI" with its ♭. Text that is not a numeral is shown as it is.
 */
export function RomanNumeral({ numeral, className }: { numeral: string; className?: string }) {
  const { t } = useTranslation();
  const parsed = parseNumeral(numeral);
  if (!parsed) return <span className={cn("font-serif", className)}>{numeral}</span>;
  const [top, bottom] = parsed.figures;
  return (
    <span
      className={cn(
        "inline-flex items-center font-serif leading-none whitespace-nowrap",
        className,
      )}
      title={isSpecial(parsed.base) ? t(`harmony.special.${parsed.base}`) : undefined}
    >
      {parsed.accidental}
      {parsed.base}
      {parsed.quality && <sup className="text-[0.7em]">{parsed.quality}</sup>}
      {bottom !== undefined ? (
        <span className="ml-px inline-flex flex-col text-[0.6em] leading-[1.05]">
          <span>{top}</span>
          <span>{bottom}</span>
        </span>
      ) : (
        top !== undefined && <sup className="text-[0.65em]">{top}</sup>
      )}
      {parsed.of.map((degree, index) => (
        // The same degree can repeat (V/V/V), so the place tells them apart.
        // biome-ignore lint/suspicious/noArrayIndexKey: the list never reorders
        <span key={index}>/{degree}</span>
      ))}
    </span>
  );
}
