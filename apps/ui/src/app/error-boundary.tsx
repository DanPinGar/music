import i18next from "i18next";
import { AlertTriangleIcon, BugIcon, FileArchiveIcon, RotateCwIcon } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { buildIssueUrl } from "@/lib/support";
import type { Platform } from "@/platform/platform";

interface ErrorBoundaryProps {
  platform: Platform;
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
  exportMessage: string | null;
  exporting: boolean;
}

/**
 * Top-level recovery boundary: catches unexpected render errors and offers offline diagnostics
 * export plus a pre-filled issue link, with zero automatic telemetry.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = {
    error: null,
    exportMessage: null,
    exporting: false,
  };

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Segno UI error boundary caught an error:", error, info.componentStack);
  }

  #exportDiagnostics = () => {
    this.setState({ exporting: true, exportMessage: null });
    void this.props.platform
      .exportDiagnostics()
      .then((result) => {
        if (result) {
          this.setState({
            exportMessage: i18next.t("diagnostics.exported", { path: result.fileName }),
          });
        }
      })
      .catch(() => {
        this.setState({ exportMessage: i18next.t("diagnostics.exportFailed") });
      })
      .finally(() => {
        this.setState({ exporting: false });
      });
  };

  #reportIssue = () => {
    const error = this.state.error;
    const url = buildIssueUrl({
      summary: error?.message ? `UI error: ${error.message.slice(0, 80)}` : undefined,
      detail: error ? `${error.name}: ${error.message}` : undefined,
    });
    void this.props.platform.openExternalUrl(url).catch((error: unknown) => {
      console.warn("Could not open issue URL:", error);
    });
  };

  override render() {
    if (!this.state.error) return this.props.children;
    const t = i18next.t.bind(i18next);
    return (
      <div
        className="flex min-h-svh items-center justify-center bg-background p-6 text-foreground"
        role="alert"
        data-testid="error-boundary"
      >
        <div className="flex w-full max-w-lg flex-col gap-4 rounded-xl border bg-card p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertTriangleIcon className="mt-0.5 size-6 shrink-0 text-destructive" />
            <div className="flex flex-col gap-1">
              <h1 className="font-heading text-lg font-semibold">
                {t("errorBoundary.title", "Something went wrong")}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t(
                  "errorBoundary.description",
                  "Segno hit an unexpected error. Your library and study data are safe on disk.",
                )}
              </p>
            </div>
          </div>

          <pre className="max-h-32 overflow-auto rounded-md border bg-muted/40 p-3 font-mono text-xs text-muted-foreground">
            {this.state.error.message || String(this.state.error)}
          </pre>

          {this.state.exportMessage && (
            <p className="text-xs text-muted-foreground">{this.state.exportMessage}</p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button onClick={() => window.location.reload()}>
              <RotateCwIcon />
              {t("errorBoundary.reload", "Reload Segno")}
            </Button>
            {this.props.platform.kind === "desktop" && (
              <Button
                variant="outline"
                disabled={this.state.exporting}
                onClick={this.#exportDiagnostics}
              >
                <FileArchiveIcon />
                {t("about.exportDiagnostics", "Export diagnostics")}
              </Button>
            )}
            <Button variant="outline" onClick={this.#reportIssue}>
              <BugIcon />
              {t("about.reportIssue", "Report an issue")}
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
