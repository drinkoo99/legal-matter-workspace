"use client";

import { useQuery } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { ErrorState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage } from "@/lib/api-client";
import { formatBytes, formatDateTime } from "@/lib/format";
import { fetchVersionUrl, type VersionItem } from "@/lib/queries";
import { useDownload } from "./use-download";

const PdfViewer = dynamic(() => import("./pdf-viewer"), {
  ssr: false,
  loading: () => (
    <p className="flex items-center justify-center gap-2 py-10 text-body-sm text-muted-foreground">
      <Loader2 aria-hidden className="size-4 animate-spin" /> Loading viewer…
    </p>
  ),
});

export type PreviewTarget = { documentId: string; title: string; version: VersionItem };

/** In-app preview of one version, loaded through a short-lived signed URL. */
export function PdfPreviewDialog({
  matterId,
  target,
  onClose,
}: {
  matterId: string;
  target: PreviewTarget | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      {target && <PreviewContent matterId={matterId} target={target} />}
    </Dialog>
  );
}

function PreviewContent({ matterId, target }: { matterId: string; target: PreviewTarget }) {
  const { version } = target;
  const download = useDownload(matterId);
  const link = useQuery({
    queryKey: ["version-url", version.id],
    queryFn: () => fetchVersionUrl(matterId, target.documentId, version.id, "inline"),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });

  return (
    <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[960px] flex-col gap-0 p-0 sm:max-w-4xl">
      <DialogHeader className="flex-row items-start justify-between gap-4 border-b border-border px-5 py-4 pr-12">
        <div className="min-w-0 space-y-1">
          <DialogTitle className="truncate font-heading text-title">{target.title}</DialogTitle>
          <DialogDescription className="font-mono text-label">
            v{version.versionNumber} · {version.pageCount} page{version.pageCount === 1 ? "" : "s"}{" "}
            · {formatBytes(version.sizeBytes)} · {formatDateTime(version.createdAt)}
          </DialogDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={download.pending}
          onClick={() => download.start(target.documentId, version.id)}
        >
          <Download /> Download
        </Button>
      </DialogHeader>
      <div className="flex-1 overflow-y-auto bg-muted px-3 py-4 sm:px-6">
        {link.isError ? (
          <ErrorState message={errorMessage(link.error)} onRetry={() => void link.refetch()} />
        ) : link.data ? (
          <PdfViewer url={link.data.url} title={target.title} />
        ) : (
          <p className="flex items-center justify-center gap-2 py-10 text-body-sm text-muted-foreground">
            <Loader2 aria-hidden className="size-4 animate-spin" /> Preparing secure preview…
          </p>
        )}
      </div>
    </DialogContent>
  );
}
