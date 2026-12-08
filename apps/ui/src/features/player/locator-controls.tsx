import { ChevronLeftIcon, ChevronRightIcon, FlagIcon, FlagOffIcon } from "lucide-react";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { useCommandRegistry } from "@/commands/commands-context";
import { Shortcut } from "@/commands/shortcut";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { isQuantize, QUANTIZES } from "./launch";
import type { PlayerRuntime } from "./player-runtime";
import { setQuantize } from "./session";

/**
 * Ableton Live's locator buttons, in the transport bar: previous, Set (adds a locator at the
 * playhead, or deletes the one selected) and next; then the quantization jumps to locators
 * wait for while playing.
 */
export function LocatorControls({ runtime }: { runtime: PlayerRuntime }) {
  const { t } = useTranslation();
  const registry = useCommandRegistry();
  const selected = useStore(runtime.session, (state) => state.selectedMarker);
  const run = (command: string) => (event: MouseEvent<HTMLButtonElement>) => {
    event.currentTarget.blur();
    registry.execute(command);
  };

  return (
    <div className="flex shrink-0 items-center" data-testid="locator-controls">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("markers.previous")}
        title={`${t("markers.previous")} (Ctrl+←)`}
        onClick={run("markers.previous")}
        data-testid="locator-previous"
      >
        <ChevronLeftIcon />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={selected ? t("markers.unset") : t("markers.set")}
        title={selected ? t("markers.unset") : t("markers.set")}
        className={cn(selected && "text-destructive")}
        onClick={run("markers.set")}
        data-testid="locator-set"
        data-mode={selected ? "delete" : "add"}
      >
        {selected ? <FlagOffIcon /> : <FlagIcon />}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("markers.next")}
        title={`${t("markers.next")} (Ctrl+→)`}
        onClick={run("markers.next")}
        data-testid="locator-next"
      >
        <ChevronRightIcon />
      </Button>
      <QuantizeControl runtime={runtime} />
    </div>
  );
}

/** What jumps to locators wait for while playing: Ableton Live's launch quantization. */
function QuantizeControl({ runtime }: { runtime: PlayerRuntime }) {
  const { t } = useTranslation();
  const quantize = useStore(runtime.session, (state) => state.quantize);
  const hasGrid = useStore(runtime.session, (state) => state.grid !== null);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className={cn(
              "h-7 gap-1.5 rounded-md px-2 font-mono text-xs text-muted-foreground hover:text-foreground",
              !hasGrid && "opacity-60",
            )}
            title={hasGrid ? t("quantize.title") : t("quantize.needsGrid")}
            data-testid="quantize"
            data-value={quantize}
          />
        }
      >
        <span className="rounded border border-current/40 px-1 text-[10px] leading-4">Q</span>
        {t(`quantize.options.${quantize}`)}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-72" finalFocus={false}>
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center justify-between">
            {t("quantize.title")}
            <Shortcut binding="Q" />
          </DropdownMenuLabel>
          <p className="px-1.5 pb-1 text-xs text-muted-foreground">
            {t("quantize.help")} {!hasGrid && t("quantize.needsGrid")}
          </p>
          <DropdownMenuRadioGroup
            value={quantize}
            onValueChange={(value) => {
              if (isQuantize(value)) setQuantize(runtime.session, value);
            }}
          >
            {QUANTIZES.map((option) => (
              <DropdownMenuRadioItem
                key={option}
                value={option}
                closeOnClick
                data-testid={`quantize-${option}`}
              >
                {t(`quantize.options.${option}`)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
