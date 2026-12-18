"use client";

import {
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  Lock,
  RefreshCw,
  UploadCloud,
  X,
  XCircle,
} from "lucide-react";
import { useParams } from "next/navigation";
import { type DragEvent, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import { formatBytes, formatDate, formatDay } from "@/lib/format";
import { putFile } from "@/lib/upload";
import { cn } from "@/lib/utils";
import type { ClientRequestView } from "@/server/services/document-requests";
import { LinkMessage, PublicShell } from "./public-shell";

type Phase = "idle" | "uploading" | "checking";

/** The client's upload page, reached through the secure link in their email. */
export function ClientUpload() {
  const { token } = useParams<{ token: string }>();
  const [view, setView] = useState<ClientRequestView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api<ClientRequestView>(`/api/public/upload/${token}`).then(
      (result) => active && setView(result),
      (error: unknown) =>
        active &&
        setLoadError(
          error instanceof ApiClientError && error.status === 404 ? "invalid" : errorMessage(error),
        ),
    );
    return () => {
      active = false;
    };
  }, [token, attempt]);

  const retry = () => {
    setLoadError(null);
    setAttempt((n) => n + 1);
  };

  return (
    <PublicShell>
      {loadError === "invalid" ? (
        <LinkMessage
          icon={<XCircle aria-hidden className="size-5 text-status-danger" />}
          title="This link is not valid"
        >
          Please open the most recent email from Vale &amp; Hart LLP, or contact your lawyer for a
          new link.
        </LinkMessage>
      ) : loadError ? (
        <LinkMessage
          icon={<RefreshCw aria-hidden className="size-5 text-muted-foreground" />}
          title="Something went wrong"
        >
          <p>{loadError}</p>
          <Button className="mt-4" variant="outline" onClick={retry}>
            Try again
          </Button>
        </LinkMessage>
      ) : !view ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-6" aria-busy="true">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <Body view={view} token={token} onChange={setView} />
      )}
    </PublicShell>
  );
}

function Body({
  view,
  token,
  onChange,
}: {
  view: ClientRequestView;
  token: string;
  onChange: (view: ClientRequestView) => void;
}) {
  switch (view.state) {
    case "submitted":
      return (
        <LinkMessage
          icon={<CheckCircle2 aria-hidden className="size-5 text-status-success" />}
          title="Thank you — document received"
        >
          <p>
            We received your upload for <strong className="text-foreground">{view.title}</strong>
            {view.submittedAt ? ` on ${formatDate(view.submittedAt)}` : ""}. Your lawyer will review
            it and contact you if anything else is needed.
          </p>
        </LinkMessage>
      );
    case "accepted":
      return (
        <LinkMessage
          icon={<CheckCircle2 aria-hidden className="size-5 text-status-success" />}
          title="This request is complete"
        >
          <p>Your document for “{view.title}” has been accepted. No further action is needed.</p>
        </LinkMessage>
      );
    case "replaced":
      return (
        <LinkMessage
          icon={<RefreshCw aria-hidden className="size-5 text-muted-foreground" />}
          title="A newer link was sent"
        >
          <p>
            This link has already been used. Please use the most recent email from Vale &amp; Hart
            LLP.
          </p>
        </LinkMessage>
      );
    case "expired":
      return (
        <LinkMessage
          icon={<Clock aria-hidden className="size-5 text-status-warning" />}
          title="This link has expired"
        >
          <p>
            For your security, upload links expire after 14 days. Please contact Vale &amp; Hart LLP
            for a new link.
          </p>
        </LinkMessage>
      );
    case "revoked":
    case "cancelled":
      return (
        <LinkMessage
          icon={<XCircle aria-hidden className="size-5 text-muted-foreground" />}
          title="This link is no longer active"
        >
          <p>
            {view.state === "cancelled"
              ? "This request was withdrawn. No upload is needed."
              : "A newer link may have been sent to you. Please use the most recent email."}
          </p>
        </LinkMessage>
      );
    default:
      return <UploadForm view={view} token={token} onChange={onChange} />;
  }
}

function UploadForm({
  view,
  token,
  onChange,
}: {
  view: ClientRequestView;
  token: string;
  onChange: (view: ClientRequestView) => void;
}) {
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const busy = phase !== "idle";
  const maxMb = Math.round(view.maxBytes / 1024 / 1024);

  const choose = (selected: File | undefined) => {
    if (!selected) return;
    const isPdf =
      selected.type === "application/pdf" || selected.name.toLowerCase().endsWith(".pdf");
    const problem = !isPdf
      ? "Please choose a PDF file."
      : selected.size === 0
        ? "The file is empty."
        : selected.size > view.maxBytes
          ? `The file is larger than ${maxMb} MB.`
          : null;
    setError(problem);
    setFile(problem ? null : selected);
  };

  const submit = async () => {
    if (!file || busy) return;
    setError(null);
    setPhase("uploading");
    try {
      const ticket = await api<{ uploadId: string; uploadUrl: string }>(
        `/api/public/upload/${token}/uploads`,
        {
          method: "POST",
          body: {
            fileName: file.name.toLowerCase().endsWith(".pdf") ? file.name : `${file.name}.pdf`,
            sizeBytes: file.size,
            contentType: "application/pdf",
          },
        },
      );
      await putFile(ticket.uploadUrl, file, setProgress);
      setPhase("checking");
      onChange(
        await api<ClientRequestView>(
          `/api/public/upload/${token}/uploads/${ticket.uploadId}/finalize`,
          {
            method: "POST",
          },
        ),
      );
    } catch (caught) {
      setPhase("idle");
      setProgress(0);
      setError(errorMessage(caught));
    }
  };

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!busy) choose(event.dataTransfer.files[0]);
  };

  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <p className="font-mono text-label text-muted-foreground">
          Document request · {view.reference}
        </p>
        <h1 className="text-headline">{view.title}</h1>
        <p className="text-body-sm text-muted-foreground">
          Dear {view.clientName}, Vale &amp; Hart LLP asks you to upload this document as a PDF.
        </p>
      </div>

      {view.reviewNote && (
        <div
          role="note"
          className="rounded-lg border border-status-warning/30 bg-status-warning-soft px-4 py-3"
        >
          <p className="text-label font-medium tracking-wide text-status-warning uppercase">
            Changes requested
          </p>
          <p className="mt-1 text-body-sm text-foreground">“{view.reviewNote}”</p>
          <p className="mt-1 text-label text-muted-foreground">
            Please upload a corrected version below.
          </p>
        </div>
      )}

      {(view.instructions || view.dueOn) && (
        <div className="space-y-2 rounded-lg border border-border bg-card px-4 py-3">
          {view.instructions && (
            <p className="text-body-sm whitespace-pre-line">{view.instructions}</p>
          )}
          {view.dueOn && (
            <p className="text-label text-muted-foreground">
              Please provide it by {formatDay(view.dueOn)}.
            </p>
          )}
        </div>
      )}

      <form
        aria-label="Upload document"
        className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5"
        onSubmit={(e) => {
          e.preventDefault();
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
          <div className="flex items-center gap-3 rounded-md border border-border px-3 py-2.5">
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
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-10 text-center transition-colors focus-within:ring-2 focus-within:ring-ring",
              dragging ? "border-primary bg-accent" : "border-border-strong/40 hover:bg-muted/60",
            )}
          >
            <UploadCloud aria-hidden className="size-7 text-muted-foreground" />
            <span className="font-medium">Choose a PDF or drop it here</span>
            <span className="text-label text-muted-foreground">PDF only, up to {maxMb} MB</span>
            <input
              id={inputId}
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              aria-label="Choose a PDF file"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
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
                : "Checking your document…"}
            </p>
          </div>
        )}

        <Button type="submit" size="lg" className="w-full" disabled={!file || busy}>
          {busy && <Loader2 aria-hidden className="animate-spin" />}
          {busy ? "Uploading…" : "Upload document"}
        </Button>
        <p className="flex items-center justify-center gap-1.5 text-label text-muted-foreground">
          <Lock aria-hidden className="size-3.5" /> Encrypted and stored privately. Link valid until{" "}
          {formatDate(view.expiresAt)}.
        </p>
      </form>
    </div>
  );
}
