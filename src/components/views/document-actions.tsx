"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArchiveRestore, ChevronDown } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, errorMessage } from "@/lib/api-client";
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABEL, type DocumentCategory } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import type { DocumentItem } from "@/lib/queries";
import { documentUpdateSchema } from "@/lib/validation";

/** Refreshes everything a document change can affect: the matter, its timeline, search and lists. */
function useRefresh(matterId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["matters", matterId] }),
      queryClient.invalidateQueries({ queryKey: ["documents"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
}

/** Rename or re-categorise a document. The PDF versions themselves never change. */
export function EditDocumentDialog({
  matterId,
  document,
  onClose,
}: {
  matterId: string;
  document: DocumentItem | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={document !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {document && (
          <EditForm key={document.id} matterId={matterId} document={document} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({
  matterId,
  document,
  onClose,
}: {
  matterId: string;
  document: DocumentItem;
  onClose: () => void;
}) {
  const refresh = useRefresh(matterId);
  const [title, setTitle] = useState(document.title);
  const [category, setCategory] = useState<DocumentCategory>(document.category);
  const [titleError, setTitleError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (input: { title: string; category: DocumentCategory }) =>
      api(`/api/matters/${matterId}/documents/${document.id}`, { method: "PATCH", body: input }),
    onSuccess: async () => {
      await refresh();
      toast.success("Document details saved");
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = documentUpdateSchema.safeParse({ title, category });
    if (!parsed.success) {
      setTitleError(parsed.error.issues.find((i) => i.path[0] === "title")?.message ?? null);
      return;
    }
    setTitleError(null);
    save.mutate(parsed.data);
  };

  return (
    <form onSubmit={submit} noValidate>
      <DialogHeader>
        <DialogTitle className="font-heading text-title">Edit document details</DialogTitle>
        <DialogDescription>
          Changes the title and category only. The PDF and its versions stay exactly as uploaded.
        </DialogDescription>
      </DialogHeader>
      <div className="my-5 space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="document-title">Title</Label>
          <Input
            id="document-title"
            value={title}
            maxLength={200}
            aria-invalid={titleError ? true : undefined}
            aria-describedby={titleError ? "document-title-error" : undefined}
            onChange={(event) => setTitle(event.target.value)}
          />
          {titleError && (
            <p id="document-title-error" className="text-label text-status-danger">
              {titleError}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="document-category">Category</Label>
          <Select value={category} onValueChange={(v) => setCategory(v as DocumentCategory)}>
            <SelectTrigger id="document-category" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DOCUMENT_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {DOCUMENT_CATEGORY_LABEL[c]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save details"}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Confirmation before archiving: the document leaves the library but nothing is deleted. */
export function ArchiveDocumentDialog({
  matterId,
  document,
  onClose,
}: {
  matterId: string;
  document: DocumentItem | null;
  onClose: () => void;
}) {
  const refresh = useRefresh(matterId);
  const archive = useMutation({
    mutationFn: (id: string) =>
      api(`/api/matters/${matterId}/documents/${id}/archive`, { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      toast.success("Document archived");
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <ConfirmDialog
      open={document !== null}
      onOpenChange={(open) => !open && onClose()}
      title={`Archive “${document?.title ?? ""}”?`}
      description="It leaves the library and search, and cannot get new versions or signatures. Every version is kept and you can restore it at any time."
      confirmLabel="Archive document"
      pending={archive.isPending}
      onConfirm={() => document && archive.mutate(document.id)}
    />
  );
}

/** Archived documents of a matter, collapsed by default, each with a Restore action. */
export function ArchivedDocuments({
  matterId,
  matterArchived,
}: {
  matterId: string;
  matterArchived: boolean;
}) {
  const [open, setOpen] = useState(false);
  const refresh = useRefresh(matterId);
  const archived = useQuery({
    queryKey: ["matters", matterId, "documents", "archived"],
    queryFn: () =>
      api<{ items: DocumentItem[] }>(`/api/matters/${matterId}/documents?archived=true`),
  });
  const restore = useMutation({
    mutationFn: (id: string) =>
      api(`/api/matters/${matterId}/documents/${id}/restore`, { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      toast.success("Document restored");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const items = archived.data?.items ?? [];
  if (items.length === 0) return null;

  return (
    <div className="mt-3">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls="archived-documents"
        onClick={() => setOpen(!open)}
      >
        <Archive aria-hidden /> Archived documents ({items.length})
        <ChevronDown
          aria-hidden
          className={open ? "rotate-180 transition-transform" : "transition-transform"}
        />
      </Button>
      {open && (
        <ul
          id="archived-documents"
          aria-label="Archived documents"
          className="mt-2 divide-y divide-border rounded-lg border border-border bg-card"
        >
          {items.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{d.title}</p>
                <p className="text-label text-muted-foreground">
                  {DOCUMENT_CATEGORY_LABEL[d.category]} · v{d.current.versionNumber} · archived{" "}
                  {d.archivedAt ? formatDate(d.archivedAt) : ""}
                </p>
              </div>
              {!matterArchived && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={restore.isPending}
                  onClick={() => restore.mutate(d.id)}
                >
                  <ArchiveRestore aria-hidden /> Restore
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
