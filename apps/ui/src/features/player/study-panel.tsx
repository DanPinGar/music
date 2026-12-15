import { ListIcon, type LucideIcon, MessageSquareTextIcon, XIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { type CommentDraft, CommentsPanel } from "./comments-panel";
import { MarkersPanel, type SectionSuggestions } from "./markers-panel";
import type { PlayerRuntime } from "./player-runtime";
import type { CommentActions } from "./use-comments";
import type { MarkerActions } from "./use-markers";

export type PanelTab = "markers" | "comments";

/** The side panel of the player: markers and comments, one tab each, shown by their symbols. */
export function StudyPanel({
  tab,
  onTabChange,
  onClose,
  runtime,
  markers,
  suggestions,
  comments,
  draft,
  onDraftChange,
}: {
  tab: PanelTab;
  onTabChange: (tab: PanelTab) => void;
  onClose: () => void;
  runtime: PlayerRuntime;
  markers: MarkerActions;
  suggestions: SectionSuggestions;
  comments: CommentActions;
  draft: CommentDraft | null;
  onDraftChange: (draft: CommentDraft | null) => void;
}) {
  const { t } = useTranslation();
  const tabs: [PanelTab, LucideIcon, string, number][] = [
    ["markers", ListIcon, t("markers.title"), markers.items.length],
    ["comments", MessageSquareTextIcon, t("comments.title"), comments.items.length],
  ];
  return (
    <aside
      className="flex w-80 shrink-0 flex-col border-l border-sidebar-border bg-sidebar/85"
      data-testid="study-panel"
    >
      <div
        className="flex h-10 shrink-0 items-center gap-1 border-b border-sidebar-border px-2"
        role="tablist"
      >
        {tabs.map(([id, Icon, label, count]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            aria-label={label}
            title={label}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground [&_svg]:size-4",
              tab === id && "bg-primary/14 text-primary ring-1 ring-primary/25",
            )}
            onClick={(event) => {
              event.currentTarget.blur();
              onTabChange(id);
            }}
            data-testid={`panel-tab-${id}`}
          >
            <Icon />
            <span className="text-muted-foreground tabular-nums">{count}</span>
          </button>
        ))}
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label={t("common.close")}
          onClick={onClose}
        >
          <XIcon />
        </Button>
      </div>
      {tab === "markers" ? (
        <MarkersPanel runtime={runtime} markers={markers} suggestions={suggestions} />
      ) : (
        <CommentsPanel
          runtime={runtime}
          comments={comments}
          draft={draft}
          onDraftChange={onDraftChange}
        />
      )}
    </aside>
  );
}
