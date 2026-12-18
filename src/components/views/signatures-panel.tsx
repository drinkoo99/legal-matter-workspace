"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Download, FileSignature, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { SectionHeading } from "@/components/app/page-header";
import { ErrorState, RowsSkeleton } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/api-client";
import { formatDate, formatDateTime } from "@/lib/format";
import { type MatterDetail, type SignatureItem, useSignatures } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useDownload } from "./use-download";

type Tone = "neutral" | "info" | "progress" | "success" | "warning" | "danger";

/** Status colours from design decision D2. */
export function signatureBadge(item: SignatureItem): { label: string; variant: Tone } {
  if (item.expired) return { label: "Expired", variant: "warning" };
  switch (item.status) {
    case "SENT":
      return { label: "Sent", variant: "neutral" };
    case "VIEWED":
      return { label: "Viewed", variant: "info" };
    case "STARTED":
      return { label: "Started", variant: "progress" };
    case "SIGNED":
      return { label: "Signed", variant: "success" };
    default:
      return { label: "Revoked", variant: "danger" };
  }
}

const STEPS = [
  { key: "sentAt", label: "Sent" },
  { key: "viewedAt", label: "Viewed" },
  { key: "startedAt", label: "Started" },
  { key: "signedAt", label: "Signed" },
] as const;

function Progress({ item }: { item: SignatureItem }) {
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Signing progress">
      {STEPS.map((step) => {
        const at = item[step.key];
        return (
          <li key={step.key} className="min-w-0">
            <span className="flex items-center gap-2">
              <span
                aria-hidden
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border",
                  at
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong/40 bg-card",
                )}
              >
                {at && <Check className="size-3" />}
              </span>
              <span className={cn("h-px flex-1", at ? "bg-primary" : "bg-border")} />
            </span>
            <span className="mt-1 block text-body-sm">{step.label}</span>
            <span className="block truncate font-mono text-label text-muted-foreground">
              {at ? formatDateTime(at) : "Pending"}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function SignaturesPanel({ matter }: { matter: MatterDetail }) {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useSignatures(matter.id);
  const download = useDownload(matter.id);
  const [revoking, setRevoking] = useState<SignatureItem | null>(null);
  const [evidence, setEvidence] = useState<SignatureItem | null>(null);
  const action = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api<SignatureItem>(`/api/matters/${matter.id}/signatures/${id}/${name}`, { method: "POST" }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["matters", matter.id] });
      await queryClient.invalidateQueries({ queryKey: ["emails"] });
    },
  });
  const run = (id: string, name: string, done: string) =>
    action.mutate(
      { id, name },
      { onSuccess: () => toast.success(done), onError: (e) => toast.error(errorMessage(e)) },
    );

  const items = data?.items ?? [];
  const active = items.filter((i) => ["SENT", "VIEWED", "STARTED"].includes(i.status)).length;
  const completed = items.filter((i) => i.status === "SIGNED").length;
  const archived = Boolean(matter.archivedAt);

  return (
    <section aria-labelledby="signatures-heading">
      <SectionHeading
        id="signatures-heading"
        title="Signatures"
        meta={data ? `${active} active · ${completed} completed` : undefined}
      />
      {isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="rounded-lg border border-border bg-card">
          <RowsSkeleton rows={2} />
        </div>
      ) : items.length === 0 ? (
        <div className="flex items-start gap-3 rounded-lg border border-border bg-card px-4 py-5">
          <FileSignature aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
          <p className="text-body-sm text-muted-foreground">
            No signatures yet. Use{" "}
            <strong className="font-medium text-foreground">… → Request signature</strong> on a
            document to place a field and send it to {matter.client.contactName}.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {items.map((item) => {
            const badge = signatureBadge(item);
            const open = ["SENT", "VIEWED", "STARTED"].includes(item.status);
            return (
              <li key={item.id} className="rounded-lg border border-border bg-card px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {item.document.title}{" "}
                      <span className="text-muted-foreground">· v{item.version.versionNumber}</span>
                    </span>
                    <Badge variant={badge.variant}>{badge.label}</Badge>
                  </p>
                  {item.status === "SIGNED" && (
                    <span className="flex items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setEvidence(item)}>
                        <ShieldCheck /> Evidence
                      </Button>
                      {item.signedVersion && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Download signed ${item.document.title}`}
                          disabled={download.pending}
                          onClick={() =>
                            void download.start(item.document.id, item.signedVersion!.id)
                          }
                        >
                          <Download />
                        </Button>
                      )}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-body-sm text-muted-foreground">
                  {item.signerType === "ADMIN" ? "Signed by" : "Signer:"}{" "}
                  <span className="text-foreground">{item.signerName}</span>
                  {item.signerEmail && item.signerType === "CLIENT" && ` · ${item.signerEmail}`}
                  {item.status === "SIGNED" &&
                    item.signedAt &&
                    ` · ${formatDateTime(item.signedAt)}`}
                  {item.status === "REVOKED" &&
                    item.revokedAt &&
                    ` · revoked ${formatDate(item.revokedAt)}`}
                </p>
                {item.signerType === "CLIENT" && item.status !== "REVOKED" && (
                  <div className="mt-4">
                    <Progress item={item} />
                  </div>
                )}
                {open && !archived && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    <span
                      className={cn(
                        "text-body-sm",
                        item.expired ? "text-status-warning" : "text-muted-foreground",
                      )}
                    >
                      {item.expiresAt &&
                        (item.expired ? "Secure link expired " : "Secure link expires ")}
                      {item.expiresAt && formatDate(item.expiresAt)}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {!item.expired && (
                        <Button
                          variant="link"
                          size="sm"
                          disabled={action.isPending}
                          onClick={() => run(item.id, "remind", "Reminder sent")}
                        >
                          Send reminder
                        </Button>
                      )}
                      <Button
                        variant="link"
                        size="sm"
                        disabled={action.isPending}
                        onClick={() => run(item.id, "resend", "A new signing link was sent")}
                      >
                        Resend link
                      </Button>
                      <Button
                        variant="link"
                        size="sm"
                        className="text-status-danger"
                        onClick={() => setRevoking(item)}
                      >
                        Revoke
                      </Button>
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={revoking !== null}
        onOpenChange={(o) => !o && setRevoking(null)}
        title="Revoke this signature request?"
        description={`${revoking?.signerName}'s signing link for “${revoking?.document.title}” stops working immediately. You can send a new request afterwards.`}
        confirmLabel="Revoke request"
        pending={action.isPending}
        onConfirm={() =>
          revoking &&
          action.mutate(
            { id: revoking.id, name: "revoke" },
            {
              onSuccess: () => {
                toast.success("Signature request revoked");
                setRevoking(null);
              },
              onError: (e) => toast.error(errorMessage(e)),
            },
          )
        }
      />
      <Dialog open={evidence !== null} onOpenChange={(o) => !o && setEvidence(null)}>
        {evidence?.evidence && (
          <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:max-w-xl">
            <DialogHeader>
              <DialogTitle className="font-heading text-title">Signature evidence</DialogTitle>
              <DialogDescription>
                {evidence.document.title} · v{evidence.version.versionNumber} → signed copy v
                {evidence.signedVersion?.versionNumber}
              </DialogDescription>
            </DialogHeader>
            <dl className="divide-y divide-border text-body-sm">
              {[
                [
                  "Signer",
                  `${evidence.evidence.fullName} (${evidence.signerType === "ADMIN" ? "administrator" : "client"})`,
                ],
                [
                  "Method",
                  evidence.evidence.method === "DRAWN" ? "Drawn signature" : "Typed signature",
                ],
                ["Signed at", evidence.signedAt ? formatDateTime(evidence.signedAt) : "—"],
                ["Consent", evidence.evidence.consentText],
                ["IP address", evidence.evidence.ip],
                ["Browser", evidence.evidence.userAgent],
                ["Original SHA-256", evidence.evidence.sourceSha256],
                ["Signature image SHA-256", evidence.evidence.signatureImageSha256],
                ["Signed file SHA-256", evidence.evidence.signedSha256],
              ].map(([label, value]) => (
                <div key={label} className="grid gap-1 py-2 sm:grid-cols-[170px_1fr]">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={cn("break-all", label.includes("SHA") && "font-mono text-label")}>
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
