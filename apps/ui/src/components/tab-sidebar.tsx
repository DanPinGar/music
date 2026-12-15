import { PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const PREFIX = "segno.sidebar.";

function readOpen(id: string): boolean {
  try {
    return localStorage.getItem(`${PREFIX}${id}`) !== "closed";
  } catch {
    return true;
  }
}

function writeOpen(id: string, open: boolean): void {
  try {
    localStorage.setItem(`${PREFIX}${id}`, open ? "open" : "closed");
  } catch {
    // Storage unavailable: defaults to open next time.
  }
}

/** Remembers whether a tab's left sidebar is open or collapsed. */
export function useSidebar(id: string) {
  const [open, setOpen] = useState(() => readOpen(id));
  const toggle = useCallback(() => {
    setOpen((was) => {
      const next = !was;
      writeOpen(id, next);
      return next;
    });
  }, [id]);
  const show = useCallback(() => {
    setOpen(true);
    writeOpen(id, true);
  }, [id]);
  return { open, toggle, show };
}

/**
 * Collapsible left sidebar shared by Analysis, Theory, Glossary and History: when open it renders
 * the navigation pane with a collapse button in its header; when closed it shrinks to a slim edge
 * rail with a single button to bring it back without covering content.
 */
export function CollapsibleSidebar({
  id,
  label,
  title,
  subtitle,
  children,
  className,
}: {
  id: string;
  label: string;
  title: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  const { open, toggle } = useSidebar(id);

  if (!open) {
    return (
      <aside
        className="flex shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar/90 p-1.5"
        aria-label={label}
        data-testid="sidebar"
        data-open="false"
      >
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={toggle}
          title={t("common.showSidebar")}
          aria-label={t("common.showSidebar")}
          data-testid="sidebar-toggle"
        >
          <PanelLeftOpenIcon className="size-4" />
        </Button>
      </aside>
    );
  }

  return (
    <nav
      className={cn(
        "flex w-62 shrink-0 flex-col gap-1 overflow-y-auto border-r border-sidebar-border bg-sidebar/85 p-3",
        className,
      )}
      aria-label={label}
      data-testid="sidebar"
      data-open="true"
    >
      <div className="flex items-center justify-between gap-1 px-1.5 pb-0.5">
        <h1 className="font-heading text-base font-semibold tracking-tight">{title}</h1>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={toggle}
          title={t("common.hideSidebar")}
          aria-label={t("common.hideSidebar")}
          className="text-muted-foreground hover:text-foreground"
          data-testid="sidebar-toggle"
        >
          <PanelLeftCloseIcon className="size-4" />
        </Button>
      </div>
      {subtitle && (
        <p className="border-b border-sidebar-border/80 px-1.5 pb-2.5 mb-1.5 text-xs leading-relaxed text-muted-foreground">
          {subtitle}
        </p>
      )}
      {children}
    </nav>
  );
}
