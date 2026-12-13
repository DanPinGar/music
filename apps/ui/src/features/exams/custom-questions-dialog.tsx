import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  addCustomQuestion,
  type CustomQuestion,
  customQuestionsStore,
  deleteCustomQuestion,
  updateCustomQuestion,
  validateCustomQuestion,
} from "./custom-questions";

interface Draft {
  readonly editingId: string | null;
  readonly prompt: string;
  readonly options: [string, string, string, string];
  readonly answer: number;
  readonly explanation: string;
}

const EMPTY_DRAFT: Draft = {
  editingId: null,
  prompt: "",
  options: ["", "", "", ""],
  answer: 0,
  explanation: "",
};

function draftFrom(item: CustomQuestion): Draft {
  return {
    editingId: item.id,
    prompt: item.prompt,
    options: [
      item.options[0] ?? "",
      item.options[1] ?? "",
      item.options[2] ?? "",
      item.options[3] ?? "",
    ],
    answer: item.answer,
    explanation: item.explanation,
  };
}

/** Dialog to create, edit and delete user-authored multiple-choice exam questions. */
export function CustomQuestionsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const items = useStore(customQuestionsStore);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setDraft(EMPTY_DRAFT);
    setError(null);
  };

  const setOption = (index: number, value: string) => {
    const next: [string, string, string, string] = [...draft.options];
    next[index] = value;
    setDraft({ ...draft, options: next });
    setError(null);
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = validateCustomQuestion(
      draft.prompt,
      draft.options,
      draft.answer,
      draft.explanation,
    );
    if (!result.ok) {
      setError(t(`exams.customError.${result.reason}`));
      return;
    }
    if (draft.editingId) {
      updateCustomQuestion(draft.editingId, result.value);
    } else {
      addCustomQuestion(result.value);
    }
    reset();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent
        className="flex max-h-[85vh] flex-col gap-4 overflow-hidden sm:max-w-2xl"
        data-testid="custom-questions-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t("exams.customTitle")}</DialogTitle>
          <DialogDescription>{t("exams.customDescription")}</DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          <form onSubmit={submit} className="flex flex-col gap-3 rounded-lg border p-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="custom-question-prompt" className="text-xs font-medium">
                {t("exams.customPrompt")}
              </label>
              <Input
                id="custom-question-prompt"
                value={draft.prompt}
                onChange={(event) => {
                  setDraft({ ...draft, prompt: event.target.value });
                  setError(null);
                }}
                placeholder={t("exams.customPromptPlaceholder")}
                data-testid="custom-question-prompt"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium">{t("exams.customOptions")}</span>
              {draft.options.map((value, index) => (
                // Fixed 4 option slots.
                // biome-ignore lint/suspicious/noArrayIndexKey: fixed 4 option positions
                <div key={index} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="custom-question-answer"
                    checked={draft.answer === index}
                    onChange={() => {
                      setDraft({ ...draft, answer: index });
                      setError(null);
                    }}
                    aria-label={t("exams.customMarkRight", { number: index + 1 })}
                    className="size-4 accent-primary"
                    data-testid={`custom-question-radio-${index}`}
                  />
                  <Input
                    value={value}
                    onChange={(event) => setOption(index, event.target.value)}
                    placeholder={
                      index < 2
                        ? t("exams.customOptionRequired", { number: index + 1 })
                        : t("exams.customOptionOptional", { number: index + 1 })
                    }
                    data-testid={`custom-question-option-${index}`}
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="custom-question-explanation" className="text-xs font-medium">
                {t("exams.customExplanation")}
              </label>
              <Input
                id="custom-question-explanation"
                value={draft.explanation}
                onChange={(event) => setDraft({ ...draft, explanation: event.target.value })}
                placeholder={t("exams.customExplanationPlaceholder")}
                data-testid="custom-question-explanation"
              />
            </div>

            {error && (
              <p className="text-xs text-rose-400" data-testid="custom-question-error">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              {draft.editingId && (
                <Button type="button" variant="ghost" size="sm" onClick={reset}>
                  {t("exams.customCancel")}
                </Button>
              )}
              <Button type="submit" size="sm" data-testid="custom-question-save">
                <PlusIcon />
                {draft.editingId ? t("exams.customSaveEdit") : t("exams.customAdd")}
              </Button>
            </div>
          </form>

          {items.length === 0 ? (
            <p className="text-center text-xs text-muted-foreground">{t("exams.customEmpty")}</p>
          ) : (
            <ul className="flex flex-col gap-2" data-testid="custom-questions-list">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{item.prompt}</p>
                    <p className="text-xs text-emerald-300">
                      {t("exams.rightAnswer")}
                      {item.options[item.answer]}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("exams.customEdit")}
                      onClick={() => {
                        setDraft(draftFrom(item));
                        setError(null);
                      }}
                    >
                      <PencilIcon className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("exams.customDelete")}
                      onClick={() => {
                        deleteCustomQuestion(item.id);
                        if (draft.editingId === item.id) reset();
                      }}
                    >
                      <Trash2Icon className="size-3.5 text-muted-foreground" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
