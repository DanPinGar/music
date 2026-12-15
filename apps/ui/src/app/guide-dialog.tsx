import { BookOpenIcon } from "lucide-react";
import { isValidElement, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

type GuideLang = "es" | "en";

const guideCache = new Map<GuideLang, string>();

async function loadGuide(lang: GuideLang): Promise<string> {
  const cached = guideCache.get(lang);
  if (cached !== undefined) return cached;
  const loaded =
    lang === "es"
      ? await import("@guide/es/README.md?raw")
      : await import("@guide/en/README.md?raw");
  guideCache.set(lang, loaded.default);
  return loaded.default;
}

interface GuideSection {
  readonly id: string;
  readonly title: string;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function extractSections(markdown: string): GuideSection[] {
  const sections: GuideSection[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const match = /^##\s+(.+)$/.exec(line.trim());
    if (match?.[1]) {
      const title = match[1].replaceAll("`", "").trim();
      sections.push({ id: slugifyHeading(title), title });
    }
  }
  return sections;
}

function nodeText(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return nodeText(node.props.children);
  return "";
}

const REMARK_PLUGINS = [remarkGfm];
const MARKDOWN_COMPONENTS: Components = {
  h2: ({ children, ...props }) => {
    const text = nodeText(children);
    return (
      <h2 id={slugifyHeading(text)} {...props}>
        {children}
      </h2>
    );
  },
};

/**
 * Built-in bilingual user guide reader (`F1`, `Ctrl+K`, About dialog).
 * Dynamically loads only the active language from `docs/guide/{es,en}/README.md` so it stays
 * out of the initial boot bundle while working 100 % offline.
 */
export function GuideDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const scrollRef = useRef<HTMLDivElement>(null);
  const lang: GuideLang = i18n.language.toLowerCase().startsWith("es") ? "es" : "en";
  const [markdown, setMarkdown] = useState<string>(() => guideCache.get(lang) ?? "");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const cached = guideCache.get(lang);
    if (cached !== undefined) {
      setMarkdown(cached);
      return;
    }
    void loadGuide(lang).then((content) => {
      if (!cancelled) setMarkdown(content);
    });
    return () => {
      cancelled = true;
    };
  }, [open, lang]);

  const sections = useMemo(() => extractSections(markdown), [markdown]);

  const jumpTo = (id: string) => {
    const target = scrollRef.current?.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex h-[min(86vh,54rem)] flex-col sm:max-w-[min(64rem,calc(100%-2rem))]"
        data-testid="guide-dialog"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpenIcon className="size-4 text-primary" />
            {t("guide.title")}
          </DialogTitle>
          <DialogDescription>{t("guide.description")}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 gap-4 overflow-hidden">
          {sections.length > 0 && (
            <nav
              aria-label={t("guide.contents")}
              className="hidden w-52 shrink-0 flex-col gap-1 overflow-y-auto border-r pr-3 md:flex"
            >
              <div className="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                {t("guide.contents")}
              </div>
              {sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => jumpTo(section.id)}
                  className="rounded-md px-2 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {section.title}
                </button>
              ))}
            </nav>
          )}

          <div ref={scrollRef} className="min-w-0 flex-1 overflow-y-auto pr-2">
            <article className="space-y-3 text-sm leading-relaxed text-foreground/90 [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-xs [&_h1]:font-heading [&_h1]:text-xl [&_h1]:font-semibold [&_h2]:mt-6 [&_h2]:border-b [&_h2]:pb-1.5 [&_h2]:font-heading [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-4 [&_h3]:font-heading [&_h3]:text-sm [&_h3]:font-semibold [&_hr]:my-4 [&_hr]:border-border [&_li]:ml-5 [&_li]:list-disc [&_ol_li]:list-decimal [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:border [&_pre]:bg-muted/50 [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_table]:w-full [&_table]:border-collapse [&_table]:text-xs [&_td]:border [&_td]:px-2.5 [&_td]:py-1.5 [&_th]:border [&_th]:bg-muted/50 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left">
              <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
                {markdown}
              </ReactMarkdown>
            </article>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
