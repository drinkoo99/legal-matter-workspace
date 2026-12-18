"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Lock, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { SectionHeading } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { type NoteItem, useNotes } from "@/lib/queries";
import { type NoteInput, noteSchema } from "@/lib/validation";

export function NotesPanel({ matterId, archived }: { matterId: string; archived: boolean }) {
  const [adding, setAdding] = useState(false);
  const { data, isLoading, isError, error, refetch } = useNotes(matterId);
  return (
    <section aria-labelledby="notes-heading">
      <SectionHeading
        id="notes-heading"
        title="Matter notes"
        action={
          !archived && !adding ? (
            <Button
              variant="link"
              size="sm"
              className="h-auto px-0"
              onClick={() => setAdding(true)}
            >
              <Plus /> Add note
            </Button>
          ) : undefined
        }
      />
      <p className="mb-3 flex items-center gap-1.5 text-label text-muted-foreground">
        <Lock aria-hidden className="size-3.5" /> Internal to the firm — never shown to clients.
      </p>
      {adding && <NoteForm matterId={matterId} onDone={() => setAdding(false)} />}
      {isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : data.items.length === 0 ? (
        <p className="border-t border-border py-4 text-body-sm text-muted-foreground">
          No notes yet.
        </p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {data.items.map((note) => (
            <NoteRow key={note.id} matterId={matterId} note={note} archived={archived} />
          ))}
        </ul>
      )}
    </section>
  );
}

function NoteRow({
  matterId,
  note,
  archived,
}: {
  matterId: string;
  note: NoteItem;
  archived: boolean;
}) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <li className="py-3">
        <NoteForm matterId={matterId} note={note} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li className="group py-3">
      <p className="text-body-sm break-words whitespace-pre-line">{note.body}</p>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <span className="text-label text-muted-foreground">
          {note.author.name}
          {note.edited && " · edited"}
        </span>
        <span className="flex items-center gap-1">
          <span className="font-mono text-label text-muted-foreground">
            {formatDateTime(note.createdAt)}
          </span>
          {!archived && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
              aria-label="Edit note"
              onClick={() => setEditing(true)}
            >
              <Pencil />
            </Button>
          )}
        </span>
      </div>
    </li>
  );
}

function NoteForm({
  matterId,
  note,
  onDone,
}: {
  matterId: string;
  note?: NoteItem;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<NoteInput>({
    resolver: zodResolver(noteSchema),
    defaultValues: { body: note?.body ?? "" },
  });
  const save = useMutation({
    mutationFn: (values: NoteInput) =>
      note
        ? api<NoteItem>(`/api/matters/${matterId}/notes/${note.id}`, {
            method: "PATCH",
            body: values,
          })
        : api<NoteItem>(`/api/matters/${matterId}/notes`, { method: "POST", body: values }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["matters", matterId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      toast.success(note ? "Note updated" : "Note added");
      onDone();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <form
      onSubmit={handleSubmit((values) => save.mutate(values))}
      noValidate
      className="mb-3 space-y-2 rounded-md border border-border bg-card p-3"
      aria-label={note ? "Edit note" : "New note"}
    >
      <Textarea
        autoFocus
        rows={3}
        aria-label="Note"
        placeholder="Internal note for the matter file"
        aria-invalid={errors.body ? true : undefined}
        {...register("body")}
      />
      {errors.body && <p className="text-label text-status-danger">{errors.body.message}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={save.isPending}>
          {save.isPending && <Loader2 aria-hidden className="animate-spin" />}
          {note ? "Save" : "Add note"}
        </Button>
      </div>
    </form>
  );
}
