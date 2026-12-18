"use client";

import { useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, UploadCloud, X } from "lucide-react";
import { type DragEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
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
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import {
  DEFAULT_MAX_UPLOAD_MB,
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABEL,
  type DocumentCategory,
} from "@/lib/domain";
import { formatBytes } from "@/lib/format";
import type { DocumentDetail } from "@/lib/queries";
import { putFile } from "@/lib/upload";
import { cn } from "@/lib/utils";

export type UploadTarget = { documentId: string; title: string; nextVersion: number } | null;

type Phase = "idle" | "uploading" | "checking";

/**
 * Upload a new document (target = null) or a new version of an existing one. Three steps:
 * request a signed URL, upload the file straight to storage, ask the server to validate and
 * record it. The dialog cannot be closed or resubmitted while a step is running.
 */
export function UploadDocumentDialog({
  matterId,
  open,
  target,
  onOpenChange,
}: {
  matterId: string;
  open: boolean;
  target: UploadTarget;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <UploadContent matterId={matterId} target={target} onOpenChange={onOpenChange} />}
    </Dialog>
  );
}

function checkFile(file: File, maxBytes: number): string | null {
  const looksLikePdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
  if (!looksLikePdf) return "Only PDF files can be uploaded.";
  if (file.size === 0) return "The file is empty.";
  if (file.size > maxBytes) return `The file is larger than ${maxBytes / 1024 / 1024} MB.`;
  return null;
}

function UploadContent({
  matterId,
  target,
  onOpenChange,
}: {
  matterId: string;
  target: UploadTarget;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<DocumentCategory | "">("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const busy = phase !== "idle";
  const maxBytes = DEFAULT_MAX_UPLOAD_MB * 1024 * 1024;

  const choose = (selected: File | undefined) => {
    if (!selected) return;
    const problem = checkFile(selected, maxBytes);
    setError(problem);
    setFile(problem ? null : selected);
    if (!problem && !target && !title) setTitle(selected.name.replace(/\.pdf$/i, ""));
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!busy) choose(event.dataTransfer.files[0]);
  };

  const submit = async () => {
    if (!file || busy) return;
    if (!target && !category) {
      setError("Choose a category.");
      return;
    }
    setError(null);
    setPhase("uploading");
    setProgress(0);
    try {
      const ticket = await api<{ uploadId: string; uploadUrl: string }>(
        `/api/matters/${matterId}/documents/uploads`,
        {
          method: "POST",
          body: {
            fileName: file.name.toLowerCase().endsWith(".pdf") ? file.name : `${file.name}.pdf`,
            sizeBytes: file.size,
            contentType: "application/pdf",
            ...(target && { documentId: target.documentId }),
          },
        },
      );
      await putFile(ticket.uploadUrl, file, setProgress);
      setPhase("checking");
      const document = await api<DocumentDetail>(
        `/api/matters/${matterId}/documents/uploads/${ticket.uploadId}/finalize`,
        { method: "POST", body: target ? {} : { title: title.trim(), category } },
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["matters", matterId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      toast.success(
        target
          ? `Version ${document.current.versionNumber} of “${document.title}” uploaded`
          : `“${document.title}” uploaded`,
      );
      onOpenChange(false);
    } catch (caught) {
      setPhase("idle");
      const fieldError =
        caught instanceof ApiClientError ? Object.values(caught.fieldErrors ?? {})[0]?.[0] : null;
      setError(fieldError ?? errorMessage(caught));
    }
  };

  return (
    <DialogContent
      className="p-6 sm:max-w-lg"
      onInteractOutside={(event) => busy && event.preventDefault()}
      onEscapeKeyDown={(event) => busy && event.preventDefault()}
      showCloseButton={!busy}
    >
      <DialogHeader>
        <DialogTitle className="font-heading text-title">
          {target ? "Upload new version" : "Upload document"}
        </DialogTitle>
        <DialogDescription>
          {target
            ? `“${target.title}” will become version ${target.nextVersion}. Earlier versions are kept.`
            : `PDF only, up to ${DEFAULT_MAX_UPLOAD_MB} MB. Files are stored privately.`}
        </DialogDescription>
      </DialogHeader>

      <form
        className="space-y-4"
        aria-label={target ? "Upload new version" : "Upload document"}
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {error && (
          <p
            role="alert"
            className="rounded-md bg-status-danger-soft px-3 py-2 text-body-sm text-status-danger"
          >
            {error}
          </p>
        )}

        {file ? (
          <div className="flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2.5">
            <FileText aria-hidden className="size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-body-sm font-medium">{file.name}</p>
              <p className="font-mono text-label text-muted-foreground">{formatBytes(file.size)}</p>
            </div>
            {!busy && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Remove selected file"
                onClick={() => setFile(null)}
              >
                <X />
              </Button>
            )}
          </div>
        ) : (
          <label
            htmlFor={inputId}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center transition-colors focus-within:ring-2 focus-within:ring-ring",
              dragging ? "border-primary bg-accent" : "border-border-strong/40 hover:bg-muted/60",
            )}
          >
            <UploadCloud aria-hidden className="size-6 text-muted-foreground" />
            <span className="text-body-sm font-medium">Drop a PDF here or choose a file</span>
            <span className="text-label text-muted-foreground">
              PDF, up to {DEFAULT_MAX_UPLOAD_MB} MB
            </span>
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              aria-label="Choose a PDF file"
              onChange={(event) => {
                choose(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </label>
        )}

        {!target && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${inputId}-title`} className="text-body-sm font-medium">
                Title
              </Label>
              <Input
                id={`${inputId}-title`}
                value={title}
                maxLength={200}
                disabled={busy}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="Defaults to the file name"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor={`${inputId}-category`} className="text-body-sm font-medium">
                Category
              </Label>
              <Select
                value={category}
                disabled={busy}
                onValueChange={(value) => setCategory(value as DocumentCategory)}
              >
                <SelectTrigger id={`${inputId}-category`} className="w-full">
                  <SelectValue placeholder="Choose a category" />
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
        )}

        {busy && (
          <div className="space-y-1.5" aria-live="polite">
            <div
              role="progressbar"
              aria-label="Upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              className="h-1.5 overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full bg-primary transition-[width]"
                style={{ width: `${phase === "checking" ? 100 : Math.round(progress * 100)}%` }}
              />
            </div>
            <p className="text-label text-muted-foreground">
              {phase === "uploading"
                ? `Uploading… ${Math.round(progress * 100)}%`
                : "Checking the PDF and saving…"}
            </p>
          </div>
        )}

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={!file || busy}>
            {busy && <Loader2 aria-hidden className="animate-spin" />}
            {target ? "Upload version" : "Upload"}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
