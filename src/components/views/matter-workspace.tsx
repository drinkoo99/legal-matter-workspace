"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, Building2, FileText, MoreHorizontal, Pencil, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { SectionHeading } from "@/components/app/page-header";
import { ArchivedBadge, MatterStatusBadge, PriorityLabel } from "@/components/app/status";
import { ErrorState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiClientError, api, errorMessage } from "@/lib/api-client";
import { daysBetween, todayIso } from "@/lib/dates";
import { formatDate, formatDay } from "@/lib/format";
import { type MatterDetail, useMatter } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { ActivityTimeline } from "./activity-timeline";
import { MatterArchiveAction } from "./matter-archive-action";
import { MatterFormDialog } from "./matter-form-dialog";
import { NotesPanel } from "./notes-panel";
import { TasksPanel } from "./tasks-panel";

export function MatterWorkspace() {
  const { id } = useParams<{ id: string }>();
  const { data: matter, isLoading, isError, error, refetch } = useMatter(id);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);

  useBreadcrumbs(
    matter
      ? [
          { label: "Matters", href: "/matters" },
          { label: matter.client.name, href: `/clients/${matter.client.id}` },
          { label: matter.reference, mono: true },
        ]
      : [{ label: "Matters", href: "/matters" }, { label: "…" }],
  );

  if (isError) {
    const missing = error instanceof ApiClientError && error.status === 404;
    return (
      <ErrorState
        message={missing ? "This matter does not exist." : errorMessage(error)}
        onRetry={missing ? undefined : () => void refetch()}
      />
    );
  }
  if (isLoading || !matter) return <WorkspaceSkeleton />;

  const archived = Boolean(matter.archivedAt);

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 border-b border-border pb-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-label text-muted-foreground">{matter.reference}</span>
            <MatterStatusBadge status={matter.status} />
            <PriorityLabel priority={matter.priority} />
            {archived && <ArchivedBadge />}
          </div>
          <h1 className="text-headline text-balance sm:text-display">{matter.title}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm text-muted-foreground">
            <Link
              href={`/clients/${matter.client.id}`}
              className="inline-flex items-center gap-1.5 font-medium text-foreground hover:underline"
            >
              <Building2 aria-hidden className="size-4 text-muted-foreground" />
              {matter.client.name}
            </Link>
            {matter.client.address && (
              <span className="border-l border-border pl-3">{matter.client.address}</span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline" disabled={archived} onClick={() => setEditing(true)}>
            <Pencil /> Edit matter
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="More matter actions">
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                variant={archived ? "default" : "destructive"}
                onSelect={() => setArchiving(true)}
              >
                {archived ? <RotateCcw aria-hidden /> : <Archive aria-hidden />}
                {archived ? "Restore matter" : "Archive matter"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {archived && <ArchivedNotice matter={matter} />}

      <div className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-10 lg:col-span-8">
          <Overview matter={matter} />
          <DocumentsPlaceholder />
        </div>
        <div className="space-y-10 lg:col-span-4">
          <TasksPanel matter={matter} />
          <NotesPanel matterId={matter.id} archived={archived} />
          <ActivityTimeline matterId={matter.id} />
        </div>
      </div>

      <MatterFormDialog open={editing} onOpenChange={setEditing} matter={matter} />
      <MatterArchiveAction
        matterId={matter.id}
        title={matter.title}
        archived={archived}
        open={archiving}
        onOpenChange={setArchiving}
      />
    </div>
  );
}

function ArchivedNotice({ matter }: { matter: MatterDetail }) {
  const queryClient = useQueryClient();
  const restore = useMutation({
    mutationFn: () => api<MatterDetail>(`/api/matters/${matter.id}/restore`, { method: "POST" }),
    onSuccess: async (data) => {
      queryClient.setQueryData(["matters", matter.id], data);
      await queryClient.invalidateQueries({ queryKey: ["matters"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Matter restored");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-border bg-muted px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-body-sm">
        This matter was archived on {formatDate(matter.archivedAt!)}. It is read-only until it is
        restored.
      </p>
      <Button
        variant="outline"
        size="sm"
        disabled={restore.isPending}
        onClick={() => restore.mutate()}
      >
        <RotateCcw /> Restore
      </Button>
    </div>
  );
}

function Overview({ matter }: { matter: MatterDetail }) {
  const today = todayIso();
  return (
    <section aria-labelledby="overview-heading">
      <SectionHeading id="overview-heading" title="Matter overview" />
      {matter.description ? (
        <p className="max-w-prose whitespace-pre-line text-foreground">{matter.description}</p>
      ) : (
        <p className="text-body-sm text-muted-foreground">No overview has been written yet.</p>
      )}

      <div className="mt-6 grid gap-6 border-t border-border pt-5 sm:grid-cols-3">
        <div>
          <h3 className="mb-2 font-sans text-label font-medium tracking-wide text-muted-foreground uppercase">
            Client contact
          </h3>
          <p className="font-medium">{matter.client.contactName}</p>
          {matter.client.contactTitle && (
            <p className="text-body-sm text-muted-foreground">{matter.client.contactTitle}</p>
          )}
          <a
            href={`mailto:${matter.client.email}`}
            className="block truncate text-body-sm text-primary hover:underline"
          >
            {matter.client.email}
          </a>
          {matter.client.phone && (
            <p className="font-mono text-label text-muted-foreground">{matter.client.phone}</p>
          )}
        </div>
        <div>
          <h3 className="mb-2 font-sans text-label font-medium tracking-wide text-muted-foreground uppercase">
            Key dates
          </h3>
          {matter.keyDates.length === 0 ? (
            <p className="text-body-sm text-muted-foreground">None recorded</p>
          ) : (
            <dl className="space-y-2">
              {matter.keyDates.map((k) => {
                const days = daysBetween(today, k.date);
                const attention = k.isDeadline && days <= 7 && matter.status !== "CLOSED";
                return (
                  <div key={k.id}>
                    <dt className="text-body-sm text-muted-foreground">
                      {k.label}
                      {k.isDeadline && <span className="sr-only"> (deadline)</span>}
                    </dt>
                    <dd
                      className={cn("text-body-sm font-medium", attention && "text-status-warning")}
                    >
                      {formatDay(k.date)}
                      {attention && days < 0 && <span className="font-normal"> · passed</span>}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
        <div>
          <h3 className="mb-2 font-sans text-label font-medium tracking-wide text-muted-foreground uppercase">
            Matter details
          </h3>
          <dl className="space-y-1.5 text-body-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Practice area</dt>
              <dd className="text-right">{matter.practiceArea}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Opened</dt>
              <dd className="text-right">{formatDay(matter.openedOn)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Created by</dt>
              <dd className="text-right">{matter.createdBy.name}</dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}

function DocumentsPlaceholder() {
  return (
    <section aria-labelledby="documents-heading">
      <SectionHeading id="documents-heading" title="Documents" />
      <div className="flex items-start gap-3 rounded-lg border border-dashed border-border px-4 py-5">
        <FileText aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <div>
          <p className="font-medium">Documents, client requests and signatures</p>
          <p className="mt-0.5 text-body-sm text-muted-foreground">
            Secure document storage, versioning, client upload requests and e-signatures will appear
            in this workspace in the next release.
          </p>
        </div>
      </div>
    </section>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="space-y-8" aria-busy="true" aria-label="Loading matter">
      <div className="space-y-3 border-b border-border pb-6">
        <Skeleton className="h-4 w-48" />
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-4 w-1/3" />
      </div>
      <div className="grid gap-10 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-8">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
        <div className="space-y-3 lg:col-span-4">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </div>
  );
}
