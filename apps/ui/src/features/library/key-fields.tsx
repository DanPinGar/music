import { XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { KEYS, keyInfo, keyName, type MusicalKey, signatureShort } from "./musical-keys";

const SELECT =
  "h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2 text-base outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm dark:bg-input/30 [&_option]:bg-popover [&_option]:text-popover-foreground";

const MAJORS = KEYS.filter((key) => key.endsWith(" major"));
const MINORS = KEYS.filter((key) => key.endsWith(" minor"));

/**
 * Picks one of the 30 keys, major ones and then minor ones, each from seven flats to seven
 * sharps and shown with its signature ("Mi♭ mayor · 3♭"); the empty option is `placeholder`.
 */
export function KeySelect({
  value,
  onChange,
  placeholder,
  exclude = [],
  className,
  ...props
}: {
  value: string;
  onChange: (key: MusicalKey | "") => void;
  placeholder: string;
  /** Keys not offered (already chosen elsewhere). */
  exclude?: readonly string[];
  className?: string;
  id?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  const { t, i18n } = useTranslation();
  const option = (key: MusicalKey) => {
    const info = keyInfo(key);
    return (
      info && (
        <option key={key} value={key} disabled={exclude.includes(key)}>
          {keyName(info, i18n.language)} · {signatureShort(info.signature)}
        </option>
      )
    );
  };
  return (
    <select
      {...props}
      value={value}
      onChange={(event) => {
        const chosen = event.currentTarget.value;
        onChange(KEYS.find((key) => key === chosen) ?? "");
      }}
      className={cn(SELECT, className)}
    >
      <option value="">{placeholder}</option>
      <optgroup label={t("musicalKeys.majors")}>{MAJORS.map(option)}</optgroup>
      <optgroup label={t("musicalKeys.minors")}>{MINORS.map(option)}</optgroup>
    </select>
  );
}

/** The other keys a song passes through, in order: each removable, and one more to add. */
export function OtherKeysField({
  id,
  keys,
  own,
  onChange,
}: {
  id: string;
  keys: readonly string[];
  own: string;
  onChange: (keys: string[]) => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className="flex flex-col gap-1.5">
      <KeySelect
        id={id}
        value=""
        placeholder={t("library.editOtherKeysAdd")}
        exclude={[own, ...keys]}
        onChange={(key) => {
          if (key) onChange([...keys, key]);
        }}
        data-testid="edit-other-keys"
      />
      {keys.length > 0 && (
        <ul className="flex flex-wrap gap-1" data-testid="edit-other-keys-list">
          {keys.map((key) => {
            const info = keyInfo(key);
            const name = info ? keyName(info, i18n.language) : key;
            return (
              <li
                key={key}
                className="flex items-center gap-0.5 rounded-md bg-muted py-0.5 pr-0.5 pl-2 text-xs"
              >
                {name}
                <button
                  type="button"
                  className="rounded-sm p-0.5 text-muted-foreground hover:bg-background hover:text-foreground"
                  aria-label={t("library.editRemoveKey", { key: name })}
                  onClick={() => onChange(keys.filter((other) => other !== key))}
                >
                  <XIcon className="size-3" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
