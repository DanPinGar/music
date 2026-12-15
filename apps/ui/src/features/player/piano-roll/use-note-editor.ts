import {
  ApiRequestError,
  expectData,
  type Note,
  type NoteRevision,
  type Notes,
  type Video,
} from "@segno/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useApi } from "@/api/api-context";
import { byOnset } from "./edits";
import { localDraftStore, NoteEditor } from "./note-editor";

/**
 * The video's note editor: loaded with its newest notes (or the draft left unsaved), saving
 * them as new revisions, and bringing back earlier ones.
 */
export function useNoteEditor(video: Video, notes: Notes | null) {
  const { t } = useTranslation();
  const api = useApi();
  const client = useQueryClient();
  const editor = useMemo(() => new NoteEditor(localDraftStore(video.id)), [video.id]);
  const conflictToastRef = useRef<string | number | null>(null);

  useEffect(() => {
    if (notes && editor.load(notes)) toast(t("notes.editor.restored"));
  }, [editor, notes, t]);
  useEffect(() => {
    const flush = () => editor.flush();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
      if (conflictToastRef.current !== null) {
        toast.dismiss(conflictToastRef.current);
        conflictToastRef.current = null;
      }
    };
  }, [editor]);

  const mutation = useMutation({
    mutationFn: async ({ parent, notes }: { parent: number | null; notes: readonly Note[] }) =>
      expectData(
        await api.POST("/videos/{id}/notes", {
          params: { path: { id: video.id } },
          body: { parent, notes: [...notes] },
        }),
      ),
  });
  const { mutate, isPending } = mutation;

  const saveFrom = useCallback(
    (parent: number | null) => {
      const { notes } = editor.getState();
      mutate(
        { parent, notes },
        {
          onSuccess: (saved) => {
            if (conflictToastRef.current !== null) {
              toast.dismiss(conflictToastRef.current);
              conflictToastRef.current = null;
            }
            editor.saved(saved.revision.number, notes);
            client.setQueryData(["notes", video.id, saved.revision.number], saved);
            void client.invalidateQueries({ queryKey: ["videos"] });
            toast.success(t("notes.editor.saved", { number: saved.revision.number }));
          },
          onError: (error) => {
            if (error instanceof ApiRequestError && error.status === 409) {
              // A transcription (or another save) made a newer revision meanwhile.
              if (conflictToastRef.current !== null) toast.dismiss(conflictToastRef.current);
              conflictToastRef.current = toast.warning(t("notes.editor.conflict"), {
                description: error.message,
                duration: 20_000,
                action: {
                  label: t("notes.editor.saveOver"),
                  onClick: async () => {
                    try {
                      const fresh = expectData(
                        await api.GET("/videos/{id}", { params: { path: { id: video.id } } }),
                      );
                      saveFrom(fresh.notes_revision ?? null);
                    } catch (failure) {
                      toast.error(t("notes.editor.couldNotSave"), {
                        description: failure instanceof Error ? failure.message : String(failure),
                      });
                    }
                  },
                },
              });
            } else {
              toast.error(t("notes.editor.couldNotSave"), { description: error.message });
            }
          },
        },
      );
    },
    [api, client, editor, mutate, t, video.id],
  );

  const save = useCallback(() => {
    if (!isPending) saveFrom(editor.getState().parent);
  }, [editor, isPending, saveFrom]);

  /** An earlier revision's notes in the editor, to save as the newest. */
  const restore = useCallback(
    async (number: number) => {
      try {
        const earlier = await client.fetchQuery({
          queryKey: ["notes", video.id, number],
          queryFn: async () =>
            expectData(
              await api.GET("/videos/{id}/notes", {
                params: { path: { id: video.id }, query: { revision: number } },
              }),
            ),
          staleTime: Number.POSITIVE_INFINITY,
        });
        editor.apply([...earlier.notes].sort(byOnset), []);
        toast(t("notes.editor.restoredRevision", { number }));
      } catch (error) {
        toast.error(t("notes.editor.couldNotRestore"), {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [api, client, editor, t, video.id],
  );

  return { editor, save, saving: isPending, restore };
}

/** The video's revisions, newest first; asked for again when a new one appears. */
export function useRevisions(video: Video, enabled: boolean): NoteRevision[] | null {
  const api = useApi();
  const latest = video.notes_revision ?? null;
  const revisions = useQuery({
    queryKey: ["revisions", video.id, latest],
    queryFn: async () =>
      expectData(
        await api.GET("/videos/{id}/notes/revisions", { params: { path: { id: video.id } } }),
      ),
    enabled: enabled && latest !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });
  return revisions.data ?? null;
}
