"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, FolderOpen, Mail, MapPin, Pencil, Phone, Plus, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { PageHeader, SectionHeading } from "@/components/app/page-header";
import { ArchivedBadge, MatterStatusBadge, PriorityLabel } from "@/components/app/status";
import { EmptyState, ErrorState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import type { MatterPriority, MatterStatus } from "@/lib/domain";
import { formatDate, formatDay } from "@/lib/format";
import { type ClientDetail, useClient } from "@/lib/queries";
import { ClientFormDialog } from "./client-form-dialog";
import { MatterFormDialog } from "./matter-form-dialog";

export function ClientDetailView() {
  const { id } = useParams<{ id: string }>();
  const { data: client, isLoading, isError, error, refetch } = useClient(id);
  const [editing, setEditing] = useState(false);
  const [creatingMatter, setCreatingMatter] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const queryClient = useQueryClient();

  useBreadcrumbs([{ label: "Clients", href: "/clients" }, { label: client?.name ?? "…" }]);

  const archive = useMutation({
    mutationFn: () =>
      api<ClientDetail>(`/api/clients/${id}/${client?.archivedAt ? "restore" : "archive"}`, {
        method: "POST",
      }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(["clients", id], updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      setConfirming(false);
      toast.success(updated.archivedAt ? "Client archived" : "Client restored");
    },
    onError: (err) => {
      setConfirming(false);
      toast.error(errorMessage(err));
    },
  });

  if (isError) {
    const missing = error instanceof ApiClientError && error.status === 404;
    return (
      <ErrorState
        message={missing ? "This client does not exist." : errorMessage(error)}
        onRetry={missing ? undefined : () => void refetch()}
      />
    );
  }
  if (isLoading || !client) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading client">
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const archived = Boolean(client.archivedAt);
  const activeMatters = client.matters.filter((m) => !m.archivedAt);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={archived ? <ArchivedBadge /> : undefined}
        title={client.name}
        meta={`Client since ${formatDate(client.createdAt)}`}
        actions={
          <>
            <Button variant="outline" disabled={archived} onClick={() => setEditing(true)}>
              <Pencil /> Edit client
            </Button>
            <Button
              variant="outline"
              onClick={() => setConfirming(true)}
              disabled={archive.isPending}
            >
              {archived ? <RotateCcw /> : <Archive />}
              {archived ? "Restore" : "Archive"}
            </Button>
          </>
        }
      />

      <div className="grid gap-10 lg:grid-cols-12">
        <section aria-labelledby="contact-heading" className="min-w-0 lg:col-span-4">
          <SectionHeading id="contact-heading" title="Contact" />
          <div className="space-y-3 rounded-lg border border-border bg-card p-4">
            <div>
              <p className="font-medium">{client.contactName}</p>
              {client.contactTitle && (
                <p className="text-body-sm text-muted-foreground">{client.contactTitle}</p>
              )}
            </div>
            <p className="flex items-center gap-2 text-body-sm">
              <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <a href={`mailto:${client.email}`} className="truncate text-primary hover:underline">
                {client.email}
              </a>
            </p>
            {client.phone && (
              <p className="flex items-center gap-2 font-mono text-label">
                <Phone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                {client.phone}
              </p>
            )}
            {client.address && (
              <p className="flex items-start gap-2 text-body-sm">
                <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <span className="whitespace-pre-line">{client.address}</span>
              </p>
            )}
          </div>
        </section>

        <section aria-labelledby="client-matters-heading" className="min-w-0 lg:col-span-8">
          <SectionHeading
            id="client-matters-heading"
            title="Matters"
            meta={`${activeMatters.length} active · ${client.matters.length} total`}
            action={
              !archived ? (
                <Button
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  onClick={() => setCreatingMatter(true)}
                >
                  <Plus /> New matter
                </Button>
              ) : undefined
            }
          />
          {client.matters.length === 0 ? (
            <div className="rounded-lg border border-border bg-card">
              <EmptyState
                icon={FolderOpen}
                title="No matters for this client"
                action={
                  !archived ? (
                    <Button size="sm" onClick={() => setCreatingMatter(true)}>
                      <Plus /> New matter
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {client.matters.map((m) => (
                <li key={m.id}>
                  <Link
                    href={`/matters/${m.id}`}
                    className="flex flex-col gap-2 px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{m.title}</span>
                      <span className="block text-body-sm text-muted-foreground">
                        <span className="font-mono text-label">{m.reference}</span> ·{" "}
                        {m.practiceArea} · Opened {formatDay(m.openedOn)}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <PriorityLabel priority={m.priority as MatterPriority} />
                      <MatterStatusBadge status={m.status as MatterStatus} />
                      {m.archivedAt && <ArchivedBadge />}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ClientFormDialog open={editing} onOpenChange={setEditing} client={client} />
      <MatterFormDialog
        open={creatingMatter}
        onOpenChange={setCreatingMatter}
        defaultClientId={client.id}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={archived ? "Restore this client?" : "Archive this client?"}
        description={
          archived
            ? "The client returns to the active list and can be chosen for new matters."
            : activeMatters.length > 0
              ? `${client.name} still has ${activeMatters.length} active matter${activeMatters.length === 1 ? "" : "s"}. Archive those matters first; clients with active matters cannot be archived.`
              : `${client.name} leaves the active client list. Its matters and history are kept, and you can restore it at any time.`
        }
        confirmLabel={archived ? "Restore client" : "Archive client"}
        destructive={!archived}
        pending={archive.isPending}
        onConfirm={() => archive.mutate()}
      />
    </div>
  );
}
