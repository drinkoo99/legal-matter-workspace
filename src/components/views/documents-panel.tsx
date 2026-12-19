"use client";

import {
  Archive,
  Download,
  Eye,
  FileSignature,
  FileText,
  History,
  MoreHorizontal,
  Pencil,
  PenLine,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useAdmin } from "@/components/app/admin-context";
import { SectionHeading } from "@/components/app/page-header";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api-client";
import { DOCUMENT_CATEGORY_LABEL } from "@/lib/domain";
import { formatBytes, formatDate, formatDateTime } from "@/lib/format";
import { type DocumentItem, type MatterDetail, useDocument, useDocuments } from "@/lib/queries";
import { ArchiveDocumentDialog, ArchivedDocuments, EditDocumentDialog } from "./document-actions";
import { PdfPreviewDialog, type PreviewTarget } from "./pdf-preview-dialog";
import { UploadDocumentDialog, type UploadTarget } from "./upload-document-dialog";
import { useDownload } from "./use-download";

/** The matter's document library: upload, preview, download and version history. */
export function DocumentsPanel({ matter }: { matter: MatterDetail }) {
  const admin = useAdmin();
  const archived = Boolean(matter.archivedAt);
  const { data, isLoading, isError, error, refetch } = useDocuments(matter.id);
  const download = useDownload(matter.id);
  const [uploading, setUploading] = useState(false);
  const [uploadTarget, setUploadTarget] = useState<UploadTarget>(null);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);
  const [history, setHistory] = useState<DocumentItem | null>(null);
  const [editing, setEditing] = useState<DocumentItem | null>(null);
  const [archiving, setArchiving] = useState<DocumentItem | null>(null);
  const documents = data?.items ?? [];

  const openUpload = (target: UploadTarget) => {
    setUploadTarget(target);
    setUploading(true);
  };

  return (
    <section aria-labelledby="documents-heading">
      <SectionHeading
        id="documents-heading"
        title="Documents"
        meta={data ? `${documents.length} file${documents.length === 1 ? "" : "s"}` : undefined}
        action={
          !archived ? (
            <Button variant="outline" size="sm" onClick={() => openUpload(null)}>
              <Upload /> Upload document
            </Button>
          ) : undefined
        }
      />

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {isError ? (
          <ErrorState
            className="border-0"
            message={errorMessage(error)}
            onRetry={() => void refetch()}
          />
        ) : isLoading ? (
          <RowsSkeleton rows={3} />
        ) : documents.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No documents yet"
            description="Upload PDFs to keep every version of the matter's documents in one place."
            action={
              !archived ? (
                <Button size="sm" onClick={() => openUpload(null)}>
                  <Upload /> Upload document
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="@container overflow-x-auto">
            <table className="w-full text-left">
              <caption className="sr-only">Documents</caption>
              <thead className="border-b border-border text-body-sm text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Document
                  </th>
                  <th scope="col" className="hidden px-4 py-3 font-medium @xl:table-cell">
                    Category
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Version
                  </th>
                  <th scope="col" className="hidden px-4 py-3 font-medium @3xl:table-cell">
                    Updated
                  </th>
                  <th scope="col" className="hidden px-4 py-3 font-medium @3xl:table-cell">
                    Status
                  </th>
                  <th scope="col" className="px-2 py-3 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {documents.map((doc) => {
                  const current = doc.current;
                  const target: PreviewTarget = {
                    documentId: doc.id,
                    title: doc.title,
                    version: current,
                  };
                  return (
                    <tr key={doc.id} className="transition-colors hover:bg-muted/50">
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => setPreview(target)}
                              className="text-left font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                            >
                              {doc.title}
                            </button>
                            <p className="truncate text-label text-muted-foreground">
                              PDF · {formatBytes(current.sizeBytes)} · {current.uploadedBy}
                              <span className="@3xl:hidden">
                                {" "}
                                · {formatDate(current.createdAt)}
                              </span>
                              {doc.origin === "CLIENT" && " · Client upload"}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-4 py-3 text-body-sm text-muted-foreground @xl:table-cell">
                        {DOCUMENT_CATEGORY_LABEL[doc.category]}
                      </td>
                      <td className="px-4 py-3 font-mono text-label whitespace-nowrap">
                        v{current.versionNumber}
                        {current.kind === "SIGNED" && (
                          <Badge variant="success" className="ml-2 @3xl:hidden">
                            Signed
                          </Badge>
                        )}
                        {doc.versionCount > 1 && (
                          <span className="block text-muted-foreground">
                            +{doc.versionCount - 1} earlier
                          </span>
                        )}
                      </td>
                      <td className="hidden px-4 py-3 font-mono text-label whitespace-nowrap text-muted-foreground @3xl:table-cell">
                        {formatDate(current.createdAt)}
                      </td>
                      <td className="hidden px-4 py-3 @3xl:table-cell">
                        {current.kind === "SIGNED" ? (
                          <Badge variant="success">Signed</Badge>
                        ) : (
                          <Badge variant="outline">Current</Badge>
                        )}
                      </td>
                      <td className="px-2 py-3">
                        <div className="flex items-center justify-end">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Preview ${doc.title}`}
                            onClick={() => setPreview(target)}
                          >
                            <Eye />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Download ${doc.title}`}
                            disabled={download.pending}
                            onClick={() => void download.start(doc.id, current.id)}
                          >
                            <Download />
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`More actions for ${doc.title}`}
                              >
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {!archived && (
                                <DropdownMenuItem
                                  onSelect={() =>
                                    openUpload({
                                      documentId: doc.id,
                                      title: doc.title,
                                      nextVersion: current.versionNumber + 1,
                                    })
                                  }
                                >
                                  <Upload aria-hidden /> Upload new version
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onSelect={() => setHistory(doc)}>
                                <History aria-hidden /> Version history
                              </DropdownMenuItem>
                              {!archived && current.kind !== "SIGNED" && (
                                <>
                                  <DropdownMenuItem asChild>
                                    <Link
                                      href={`/matters/${matter.id}/sign?document=${doc.id}&version=${current.id}&mode=request`}
                                    >
                                      <FileSignature aria-hidden /> Request signature
                                    </Link>
                                  </DropdownMenuItem>
                                  <DropdownMenuItem asChild>
                                    <Link
                                      href={`/matters/${matter.id}/sign?document=${doc.id}&version=${current.id}&mode=self`}
                                    >
                                      <PenLine aria-hidden /> Sign as {admin.name}
                                    </Link>
                                  </DropdownMenuItem>
                                </>
                              )}
                              {!archived && (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem onSelect={() => setEditing(doc)}>
                                    <Pencil aria-hidden /> Edit details
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={() => setArchiving(doc)}>
                                    <Archive aria-hidden /> Archive document
                                  </DropdownMenuItem>
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ArchivedDocuments matterId={matter.id} matterArchived={archived} />
      <EditDocumentDialog
        matterId={matter.id}
        document={editing}
        onClose={() => setEditing(null)}
      />
      <ArchiveDocumentDialog
        matterId={matter.id}
        document={archiving}
        onClose={() => setArchiving(null)}
      />

      <UploadDocumentDialog
        matterId={matter.id}
        open={uploading}
        target={uploadTarget}
        onOpenChange={setUploading}
      />
      <VersionHistoryDialog
        matterId={matter.id}
        document={history}
        onClose={() => setHistory(null)}
        onPreview={(target) => setPreview(target)}
      />
      <PdfPreviewDialog matterId={matter.id} target={preview} onClose={() => setPreview(null)} />
    </section>
  );
}

function VersionHistoryDialog({
  matterId,
  document,
  onClose,
  onPreview,
}: {
  matterId: string;
  document: DocumentItem | null;
  onClose: () => void;
  onPreview: (target: PreviewTarget) => void;
}) {
  return (
    <Dialog open={document !== null} onOpenChange={(open) => !open && onClose()}>
      {document && (
        <VersionHistoryContent matterId={matterId} document={document} onPreview={onPreview} />
      )}
    </Dialog>
  );
}

function VersionHistoryContent({
  matterId,
  document,
  onPreview,
}: {
  matterId: string;
  document: DocumentItem;
  onPreview: (target: PreviewTarget) => void;
}) {
  const { data, isLoading, isError, error, refetch } = useDocument(matterId, document.id);
  const download = useDownload(matterId);
  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:max-w-xl">
      <DialogHeader>
        <DialogTitle className="font-heading text-title">Version history</DialogTitle>
        <DialogDescription>
          {document.title}. Versions are never changed or deleted; each upload adds a new one.
        </DialogDescription>
      </DialogHeader>
      {isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <div className="space-y-2" aria-busy="true">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : (
        <ol
          className="divide-y divide-border rounded-md border border-border"
          aria-label="Versions"
        >
          {data.versions.map((version, index) => (
            <li key={version.id} className="flex items-center gap-3 px-3 py-3">
              <span className="w-8 shrink-0 font-mono text-label font-medium">
                v{version.versionNumber}
              </span>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2 text-body-sm">
                  <span className="truncate">{version.fileName}</span>
                  {index === 0 && <Badge variant="success">Current</Badge>}
                </p>
                <p className="font-mono text-label text-muted-foreground">
                  {formatBytes(version.sizeBytes)} · {version.uploadedBy} ·{" "}
                  {formatDateTime(version.createdAt)}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Preview version ${version.versionNumber}`}
                onClick={() =>
                  onPreview({ documentId: document.id, title: document.title, version })
                }
              >
                <Eye />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Download version ${version.versionNumber}`}
                disabled={download.pending}
                onClick={() => void download.start(document.id, version.id)}
              >
                <Download />
              </Button>
            </li>
          ))}
        </ol>
      )}
    </DialogContent>
  );
}
