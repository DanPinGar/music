import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";

export interface ApiConfig {
  readonly baseUrl: string;
  readonly token: string;
}

/** Callbacks for files dragged over the window from the operating system. */
export interface FileDropHandlers {
  over(): void;
  leave(): void;
  drop(paths: string[]): void;
}

/** Video formats offered in the file picker and accepted when dropped. */
export const VIDEO_EXTENSIONS = ["mp4", "m4v", "mkv", "webm", "mov", "avi"] as const;

export function isVideoPath(path: string): boolean {
  const dot = path.lastIndexOf(".");
  if (dot <= 0 || dot === path.length - 1) return false;
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (dot < slash) return false;
  const extension = path.slice(dot + 1).toLowerCase();
  return (VIDEO_EXTENSIONS as readonly string[]).includes(extension);
}

export interface DiagnosticsExport {
  readonly fileName: string;
  readonly logsIncluded: number;
}

export interface UpdaterStatus {
  readonly configured: boolean;
  readonly disabledByEnv: boolean;
  readonly inPlaceSupported: boolean;
}

export interface UpdateInfo {
  readonly version: string;
  readonly currentVersion: string;
  readonly date: string | null;
  readonly body: string | null;
  readonly inPlaceSupported: boolean;
}

export type UpdateCheckResult =
  | { readonly status: "unconfigured" }
  | { readonly status: "up_to_date" }
  | { readonly status: "available"; readonly update: UpdateInfo };

export type UpdateInstallProgress =
  | { readonly event: "started"; readonly contentLength: number | null }
  | {
      readonly event: "progress";
      readonly chunkLength: number;
      readonly downloaded: number;
      readonly contentLength: number | null;
    }
  | { readonly event: "finished" };

export interface UpdatesApi {
  status(): Promise<UpdaterStatus>;
  check(): Promise<UpdateCheckResult>;
  install(onProgress: (progress: UpdateInstallProgress) => void): Promise<void>;
  relaunch(): Promise<void>;
}

/**
 * What the host provides: the desktop app (Tauri) or a plain browser.
 *
 * Everything native goes through this interface so the same UI runs unchanged on the
 * desktop and, later, on the web.
 */
export interface Platform {
  readonly kind: "desktop" | "web";
  /** Where the core API lives and how to authenticate with it. */
  apiConfig(): Promise<ApiConfig>;
  /** Lets the user pick a video file; its absolute path, or null when cancelled. */
  pickVideoFile(title: string): Promise<string | null>;
  /** Lets the user pick a PDF file (sheet music); its absolute path, or null when cancelled. */
  pickPdfFile(title: string): Promise<string | null>;
  /** Opens a song's saved sheet-music PDF in the operating system's default viewer (desktop). */
  openSheetMusic(videoId: string): Promise<void>;
  /** Opens an allowlisted Segno URL (GitHub Issues, Releases, or online Guide) in the browser. */
  openExternalUrl(url: string): Promise<void>;
  /** Saves a sanitized offline diagnostics ZIP (logs + environment, zero library data). */
  exportDiagnostics(): Promise<DiagnosticsExport | null>;
  /** Automatic updates (active on desktop when configured; no-op on web). */
  readonly updates: UpdatesApi;
  /** Watches files dragged onto the window; returns a function that stops watching. */
  watchFileDrops(handlers: FileDropHandlers): Promise<() => void>;
}

const desktop: Platform = {
  kind: "desktop",
  async apiConfig() {
    const config = await invoke<{ base_url: string; token: string }>("api_config");
    return { baseUrl: config.base_url, token: config.token };
  },
  async pickVideoFile(title) {
    const path = await open({
      title,
      multiple: false,
      directory: false,
      filters: [{ name: "Video", extensions: [...VIDEO_EXTENSIONS] }],
    });
    return typeof path === "string" ? path : null;
  },
  async pickPdfFile(title) {
    const path = await open({
      title,
      multiple: false,
      directory: false,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    return typeof path === "string" ? path : null;
  },
  async openSheetMusic(videoId) {
    await invoke("open_sheet_music", { videoId });
  },
  async openExternalUrl(url) {
    await invoke("open_external_url", { url });
  },
  async exportDiagnostics() {
    const result = await invoke<{ file_name: string; logs_included: number } | null>(
      "export_diagnostics",
    );
    return result ? { fileName: result.file_name, logsIncluded: result.logs_included } : null;
  },
  updates: {
    async status() {
      return invoke<UpdaterStatus>("updater_status");
    },
    async check() {
      return invoke<UpdateCheckResult>("check_for_update");
    },
    async install(onProgress) {
      const channel = new Channel<UpdateInstallProgress>();
      channel.onmessage = onProgress;
      await invoke("install_update", { onProgress: channel });
    },
    async relaunch() {
      await relaunch();
    },
  },
  async watchFileDrops(handlers) {
    return getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === "enter" || payload.type === "over") handlers.over();
      else if (payload.type === "leave") handlers.leave();
      else if (payload.type === "drop") handlers.drop(payload.paths);
    });
  },
};

/** Browser development against `segno-api serve` (see the root README). */
const web: Platform = {
  kind: "web",
  async apiConfig() {
    return {
      baseUrl: import.meta.env.VITE_API_URL ?? "http://127.0.0.1:7700",
      token: import.meta.env.VITE_API_TOKEN ?? "dev",
    };
  },
  async pickVideoFile(title) {
    // Browsers do not reveal file paths; the API dev server reads files by path.
    return window.prompt(title)?.trim() || null;
  },
  async pickPdfFile(title) {
    return window.prompt(title)?.trim() || null;
  },
  async openSheetMusic() {
    // The browser already renders PDFs inline or lets the user download them.
  },
  async openExternalUrl(url) {
    window.open(url, "_blank", "noopener,noreferrer");
  },
  async exportDiagnostics() {
    return null;
  },
  updates: {
    async status() {
      return { configured: false, disabledByEnv: false, inPlaceSupported: false };
    },
    async check() {
      return { status: "unconfigured" };
    },
    async install() {},
    async relaunch() {},
  },
  async watchFileDrops() {
    return () => {};
  },
};

export function detectPlatform(): Platform {
  return isTauri() ? desktop : web;
}
