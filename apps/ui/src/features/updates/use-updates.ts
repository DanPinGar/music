import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { usePlatform } from "@/api/api-context";
import type { UpdateInfo } from "@/platform/platform";

const LAST_CHECK_KEY = "segno.updates.lastCheck";
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const STARTUP_DELAY_MS = 5_000;

/** Returns true when at least 24 hours have passed since the last automatic update check. */
export function shouldAutoCheck(lastCheckedAt: number | null, now = Date.now()): boolean {
  if (lastCheckedAt === null || !Number.isFinite(lastCheckedAt)) return true;
  return now - lastCheckedAt >= CHECK_INTERVAL_MS;
}

function readLastCheck(): number | null {
  try {
    const raw = window.localStorage.getItem(LAST_CHECK_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLastCheck(timestamp: number): void {
  try {
    window.localStorage.setItem(LAST_CHECK_KEY, String(timestamp));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

/** Manages silent daily update checks, manual checks, download progress, and restart. */
export function useUpdates() {
  const { t } = useTranslation();
  const platform = usePlatform();
  const [available, setAvailable] = useState<UpdateInfo | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [installed, setInstalled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkingRef = useRef(false);
  const installingRef = useRef(false);
  const tRef = useRef(t);
  tRef.current = t;

  const checkForUpdates = useCallback(
    async ({ manual }: { manual: boolean }) => {
      if (checkingRef.current) return;
      checkingRef.current = true;
      setChecking(true);
      setError(null);
      try {
        const result = await platform.updates.check();
        writeLastCheck(Date.now());
        if (result.status === "available") {
          setAvailable(result.update);
          if (manual) setDialogOpen(true);
        } else if (result.status === "up_to_date") {
          setAvailable(null);
          if (manual) toast.success(tRef.current("updates.upToDate"));
        } else if (manual) {
          toast.info(tRef.current("updates.unconfigured"));
        }
      } catch (err) {
        if (manual) {
          const message = err instanceof Error ? err.message : String(err);
          setError(message);
          toast.error(tRef.current("updates.checkFailed"));
        }
      } finally {
        checkingRef.current = false;
        setChecking(false);
      }
    },
    [platform.updates],
  );

  // Silent daily check after startup when an updater endpoint is configured.
  useEffect(() => {
    if (platform.kind !== "desktop") return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    void platform.updates
      .status()
      .then((status) => {
        if (cancelled || !status.configured || status.disabledByEnv) return;
        if (!shouldAutoCheck(readLastCheck())) return;
        timer = setTimeout(() => {
          if (!cancelled) void checkForUpdates({ manual: false });
        }, STARTUP_DELAY_MS);
      })
      .catch(() => {
        // Silent startup checks never disturb the user.
      });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [platform.kind, platform.updates, checkForUpdates]);

  const installUpdate = useCallback(async () => {
    if (installingRef.current || installed) return;
    installingRef.current = true;
    setInstalling(true);
    setProgress(0);
    setError(null);
    try {
      await platform.updates.install((event) => {
        if (event.event === "started") {
          setProgress(0);
        } else if (event.event === "progress") {
          if (event.contentLength && event.contentLength > 0) {
            setProgress(Math.min(1, event.downloaded / event.contentLength));
          } else {
            setProgress(null);
          }
        } else if (event.event === "finished") {
          setProgress(1);
        }
      });
      setInstalled(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      toast.error(tRef.current("updates.installFailed"));
    } finally {
      installingRef.current = false;
      setInstalling(false);
    }
  }, [installed, platform.updates]);

  const restartToUpdate = useCallback(() => {
    void platform.updates.relaunch();
  }, [platform.updates]);

  return {
    available,
    dialogOpen,
    setDialogOpen,
    checking,
    installing,
    progress,
    installed,
    error,
    checkForUpdates,
    installUpdate,
    restartToUpdate,
  };
}
