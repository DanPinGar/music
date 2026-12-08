import { useTranslation } from "react-i18next";
import { useSystemInfo } from "@/api/use-system-info";
import { SegnoMark } from "@/components/segno-mark";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * The app's name in the app bar. Its tooltip gives the core's version and where the library
 * lives; next to it, a warning while the UI cannot reach the core.
 */
export function AppName() {
  const { t } = useTranslation();
  const system = useSystemInfo();
  const data = system.data;

  return (
    <div className="flex items-center gap-3">
      <Tooltip>
        <TooltipTrigger
          render={
            <div
              className="flex items-center gap-2 font-heading font-semibold"
              data-testid="app-name"
              data-core-version={data?.version}
            />
          }
        >
          <SegnoMark className="size-5 text-primary" />
          {t("app.name")}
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
