"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Mail, Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import type { EmailLogItem } from "@/server/email/outbox";

const STATUS: Record<string, "neutral" | "info" | "success" | "danger" | "warning"> = {
  QUEUED: "neutral",
  SENDING: "info",
  SENT: "success",
  FAILED: "danger",
  CANCELLED: "warning",
};

/**
 * Demo email log (DEMO_MODE=true): every email Docket queued, as the recipient reads it, with the
 * working client link — so the workflows can be tried without access to the clients' inboxes.
 */
export function EmailLogView() {
  useBreadcrumbs([{ label: "Email log" }]);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const log = useQuery({
    queryKey: ["emails"],
    queryFn: () =>
      api<{
        items: EmailLogItem[];
        summary: Record<string, number>;
        delivery: "resend" | "smtp" | "console" | "misconfigured";
      }>("/api/emails"),
    retry: false,
  });
  const send = useMutation({
    mutationFn: () =>
      api<{ sent: number; failed: number; retried: number; cancelled: number }>(
        "/api/emails/process",
        { method: "POST" },
      ),
    onSuccess: async (r) => {
      toast.success(
        r.sent === 0 ? "No emails were due" : `${r.sent} email${r.sent === 1 ? "" : "s"} sent`,
      );
      await queryClient.invalidateQueries({ queryKey: ["emails"] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const pending = (log.data?.summary.QUEUED ?? 0) + (log.data?.summary.SENDING ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Email log"
        meta={log.data ? `${pending} pending` : undefined}
        actions={
          <Button variant="outline" disabled={send.isPending} onClick={() => send.mutate()}>
            <Send /> Send pending emails
          </Button>
        }
      >
        <p className="max-w-2xl text-body-sm text-muted-foreground">
          Demo mode: the emails Docket sent to clients, with their secure links, so reviewers can
          open the client pages without access to the clients&apos; inboxes.
        </p>
        {log.data && (
          <p className="mt-2 max-w-2xl text-body-sm" data-testid="email-delivery-mode">
            {log.data.delivery === "resend" || log.data.delivery === "smtp" ? (
              <>
                <strong className="font-medium">
                  Delivery: {log.data.delivery === "resend" ? "Resend" : "SMTP"}.
                </strong>{" "}
                &ldquo;Sent&rdquo; means the mail server accepted the email; arrival in the inbox is
                up to the recipient&apos;s provider.
              </>
            ) : log.data.delivery === "console" ? (
              <>
                <strong className="font-medium">Delivery: log only.</strong> No email provider is
                configured, so emails are recorded here and in the server log but do not reach any
                inbox.
              </>
            ) : (
              <>
                <strong className="font-medium text-status-danger">
                  Delivery: not configured.
                </strong>{" "}
                Emails cannot be sent until the email provider settings are completed.
              </>
            )}
          </p>
        )}
      </PageHeader>
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {log.isError ? (
          <ErrorState
            className="border-0"
            message={
              log.error instanceof ApiClientError && log.error.status === 404
                ? "The email log is only available in demo mode (DEMO_MODE=true)."
                : errorMessage(log.error)
            }
          />
        ) : log.isLoading || !log.data ? (
          <RowsSkeleton rows={5} />
        ) : log.data.items.length === 0 ? (
          <EmptyState
            icon={Mail}
            title="No emails yet"
            description="Requests and signatures send emails to the client."
          />
        ) : (
          <ul className="divide-y divide-border" aria-label="Emails">
            {log.data.items.map((email) => (
              <li key={email.id} className="px-4 py-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <button
                    type="button"
                    className="min-w-0 text-left"
                    aria-expanded={open === email.id}
                    onClick={() => setOpen(open === email.id ? null : email.id)}
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{email.subject}</span>
                      <Badge
                        variant={
                          email.delivery === "logged"
                            ? "neutral"
                            : (STATUS[email.status] ?? "neutral")
                        }
                      >
                        {email.delivery === "logged" ? "logged only" : email.status.toLowerCase()}
                      </Badge>
                    </span>
                    <span className="block text-body-sm text-muted-foreground">
                      To {email.toName ? `${email.toName} <${email.to}>` : email.to} ·{" "}
                      <span className="font-mono text-label">
                        {formatDateTime(email.createdAt)}
                      </span>
                    </span>
                    {email.lastError && (
                      <span className="block text-label text-status-danger">{email.lastError}</span>
                    )}
                  </button>
                  {email.link && (
                    <Button asChild variant="outline" size="sm">
                      <a
                        href={email.link}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open client link: ${email.subject}`}
                      >
                        <ExternalLink /> Open client link
                      </a>
                    </Button>
                  )}
                </div>
                {open === email.id && (
                  <pre className="mt-3 overflow-x-auto rounded-md bg-muted p-3 font-sans text-body-sm whitespace-pre-wrap">
                    {email.text}
                  </pre>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
