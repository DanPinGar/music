import { PanelsTopLeftIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { Shortcut } from "@/commands/shortcut";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { anyShown, BARS, type LayoutStore, toggleAllBars, toggleBar } from "./layout";

/** Which bars show around the video; `F` hides them all, leaving only the video. */
export function ViewMenu({
  store,
  compact = false,
  className,
}: {
  store: LayoutStore;
  /** Just the icon, as over the video. */
  compact?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const shown = useStore(store, (state) => state.shown);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant={compact ? "secondary" : "ghost"}
            size={compact ? "icon-sm" : "sm"}
            className={cn("shrink-0", className)}
            title={t("layout.button")}
            aria-label={t("layout.button")}
            data-testid={compact ? "view-menu-overlay" : "view-menu"}
          />
        }
      >
        <PanelsTopLeftIcon />
        {!compact && t("layout.button")}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60" finalFocus={false}>
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("layout.bars")}</DropdownMenuLabel>
          {BARS.map((bar) => (
            <DropdownMenuCheckboxItem
              key={bar}
              checked={shown[bar]}
              onCheckedChange={() => toggleBar(store, bar)}
              data-testid={`view-${bar}`}
            >
              {t(`layout.${bar}`)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => toggleAllBars(store)}
          className="justify-between"
          data-testid="view-all"
        >
          {anyShown(shown) ? t("layout.hideAll") : t("layout.showAll")}
          <Shortcut binding="F" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
