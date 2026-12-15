import { useTranslation } from "react-i18next";
import { useSystemInfo } from "@/api/use-system-info";
import { SegnoMark } from "@/components/segno-mark";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * The app's name in the app bar. Clicking it opens About & licences; its tooltip gives the
 * core's version and where the library lives; next to it, a warning while the UI cannot reach
 * the core.
 */
export function AppName({ onOpenAbout }: { onOpenAbout?: () => void }) {
  const { t } = useTranslation();
  const system = useSystemInfo();
  const data = system.data;

  return (
    <div className="flex items-center gap-3">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={onOpenAbout}
              className="group flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1 font-heading text-sm font-semibold tracking-tight transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring"
              data-testid="app-name"
              data-core-version={data?.version}
            />
          }
        >
          <span className="flex size-6 items-center justify-center rounded-md bg-primary/14 text-primary ring-1 ring-primary/30 transition-colors group-hover:bg-primary/20">
            <SegnoMark className="size-3.5" />
          </span>
          <span className="text-[15px] tracking-tight">{t("app.name")}</span>
        </TooltipTrigger>
        <TooltipContent className="flex flex-col items-start">
          {data ? (
            <>
              <span>{t("status.connected", { version: data.version })}</span>
              {data.library_path && <span>{t("status.library", { path: data.library_path })}</span>}
            </>
          ) : (
            <span>{t("status.connecting")}</span>
          )}
          <span className="text-muted-foreground">{t("about.tooltipHint")}</span>
        </TooltipContent>
      </Tooltip>
      {system.isError && (
        <span
          className="flex items-center gap-2 text-xs text-destructive"
          data-testid="core-disconnected"
        >
          <span className="size-1.5 rounded-full bg-destructive" />
          {t("status.disconnected")}
        </span>
      )}
    </div>
  );
}
