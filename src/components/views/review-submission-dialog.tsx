"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, Download, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api-client";
import { formatBytes, formatDateTime } from "@/lib/format";
import { fetchVersionUrl, type RequestItem } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { REQUEST_STATUS, useRequestAction } from "./request-shared";
import { useDownload } from "./use-download";

const PdfViewer = dynamic(() => import("./pdf-viewer"), { ssr: false });

/** Review a client's submission: preview it, then accept or request changes (reason required). */
export function ReviewSubmissionDialog({
  matterId,
  request,
  onClose,
}: {
  matterId: string;
  request: RequestItem | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && onClose()}>
      {request && <ReviewContent matterId={matterId} request={request} onClose={onClose} />}
    </Dialog>
  );
}

function ReviewContent({
  matterId,
  request,
  onClose,
}: {
  matterId: string;
  request: RequestItem;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(request.submissions[0]?.id);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const action = useRequestAction(matterId);
  const download = useDownload(matterId);
  const version = request.submissions.find((s) => s.id === selected) ?? request.submissions[0];
  const canReview = request.status === "NEEDS_REVIEW";
  const link = useQuery({
    queryKey: ["version-url", version?.id],
    queryFn: () => fetchVersionUrl(matterId, request.documentId!, version!.id, "inline"),
    enabled: Boolean(version && request.documentId),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  const decide = (name: "accept" | "changes") => {
    if (name === "changes" && !note.trim()) {
      setNoteError("Explain what needs to change; the client sees this message.");
      return;
    }
    action.mutate(
      { id: request.id, action: name, body: name === "changes" ? { note: note.trim() } : {} },
      {
        onSuccess: () => {
          toast.success(
            name === "accept" ? "Submission accepted" : "Changes requested — a new link was sent",
          );
          onClose();
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  };

  return (
    <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[960px] flex-col gap-0 p-0 sm:max-w-6xl">
      <DialogHeader className="border-b border-border px-5 py-4 pr-12">
        <DialogTitle className="flex flex-wrap items-center gap-2 font-heading text-title">
          {request.title}
          <Badge variant={REQUEST_STATUS[request.status].variant}>
            {REQUEST_STATUS[request.status].label}
          </Badge>
        </DialogTitle>
        <DialogDescription>
          Review the client&apos;s submission before accepting it.
        </DialogDescription>
      </DialogHeader>
      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_360px]">
        <div className="min-h-0 overflow-y-auto bg-muted px-3 py-4 sm:px-6">
          {!version ? (
            <p className="py-10 text-center text-body-sm text-muted-foreground">
              Nothing has been submitted yet.
            </p>
          ) : link.isError ? (
            <ErrorState message={errorMessage(link.error)} onRetry={() => void link.refetch()} />
          ) : link.data ? (
            <PdfViewer url={link.data.url} title={request.title} />
          ) : (
            <p className="flex items-center justify-center gap-2 py-10 text-body-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Preparing secure preview…
            </p>
          )}
        </div>
        <aside className="space-y-5 overflow-y-auto border-t border-border p-5 lg:border-t-0 lg:border-l">
          {request.instructions && (
            <div>
              <h3 className="mb-1 font-sans text-label font-medium tracking-wide text-muted-foreground uppercase">
                Instructions
              </h3>
              <p className="text-body-sm">{request.instructions}</p>
            </div>
          )}
          <div>
            <h3 className="mb-2 font-sans text-label font-medium tracking-wide text-muted-foreground uppercase">
              Submissions
            </h3>
            <ul className="space-y-1">
              {request.submissions.map((s, i) => (
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(s.id)}
                    aria-pressed={s.id === version?.id}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md border px-3 py-2 text-left transition-colors",
                      s.id === version?.id
                        ? "border-primary bg-accent"
                        : "border-border hover:bg-muted",
                    )}
                  >
                    <span className="font-mono text-label font-medium">v{s.versionNumber}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body-sm">{s.fileName}</span>
                      <span className="block font-mono text-label text-muted-foreground">
                        {formatBytes(s.sizeBytes)} · {formatDateTime(s.createdAt)}
                      </span>
                    </span>
                    {i === 0 && <Badge variant="outline">Latest</Badge>}
                  </button>
                </li>
              ))}
            </ul>
            {version && (
              <Button
                variant="link"
                size="sm"
                className="mt-1 h-auto px-0"
                disabled={download.pending}
                onClick={() => void download.start(request.documentId!, version.id)}
              >
                <Download /> Download v{version.versionNumber}
              </Button>
            )}
          </div>
          {canReview && (
            <div className="space-y-4 border-t border-border pt-5">
              <Button
                className="w-full"
                disabled={action.isPending}
                onClick={() => decide("accept")}
              >
                <Check /> Accept submission
              </Button>
              <div className="space-y-1.5">
                <Label htmlFor="review-note" className="text-body-sm font-medium">
                  Or request changes
                </Label>
                <Textarea
                  id="review-note"
                  rows={3}
                  value={note}
                  aria-invalid={noteError ? true : undefined}
                  aria-describedby={noteError ? "review-note-error" : undefined}
                  placeholder="e.g. The scan is cropped; please upload the full page."
                  onChange={(e) => {
                    setNote(e.target.value);
                    setNoteError(null);
                  }}
                />
                {noteError && (
                  <p id="review-note-error" className="text-label text-status-danger">
                    {noteError}
                  </p>
                )}
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={action.isPending}
                  onClick={() => decide("changes")}
                >
                  Request changes
                </Button>
                <p className="text-label text-muted-foreground">
                  The client receives your message and a new upload link.
                </p>
              </div>
            </div>
          )}
        </aside>
      </div>
    </DialogContent>
  );
}
