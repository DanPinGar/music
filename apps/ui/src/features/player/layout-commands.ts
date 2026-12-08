import type { Command } from "@/commands/registry";
import { type LayoutStore, toggleAllBars, toggleBar } from "./layout";

/** Showing and hiding the bars around the video. */
export function layoutCommands(store: LayoutStore): Command[] {
  return [
    {
      id: "view.toggleBars",
      title: "commands.toggleBars",
      group: "view",
      keys: ["F"],
      run: () => toggleAllBars(store),
    },
    {
      id: "view.toggleAppBar",
      title: "commands.toggleAppBar",
      group: "view",
      run: () => toggleBar(store, "appBar"),
    },
    {
      id: "view.toggleHeader",
      title: "commands.toggleHeader",
      group: "view",
      run: () => toggleBar(store, "header"),
    },
    {
      id: "view.toggleTimeline",
      title: "commands.toggleTimeline",
      group: "view",
      run: () => toggleBar(store, "timeline"),
    },
    {
      id: "view.toggleTransport",
      title: "commands.toggleTransport",
      group: "view",
      run: () => toggleBar(store, "transport"),
    },
    {
      id: "view.toggleStatusBar",
      title: "commands.toggleStatusBar",
      group: "view",
      run: () => toggleBar(store, "statusBar"),
    },
  ];
}
