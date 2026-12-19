"use client";

import { Bell } from "lucide-react";
import Link from "next/link";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { useMarkRead } from "@/components/app/notification-bell";
import { PageHeader } from "@/components/app/page-header";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { useDashboard, useNotifications } from "@/lib/queries";
import { cn } from "@/lib/utils";

export function NotificationsView() {
  useBreadcrumbs([{ label: "Notifications" }]);
  const { data, isLoading, isError, error, refetch } = useNotifications();
  const markRead = useMarkRead();
  const dashboard = useDashboard();
  const counts = dashboard.data?.counts;
  const pending = counts
    ? [
        { label: "to review", value: counts.needsReview },
        { label: "awaiting signature", value: counts.awaitingSignature },
        { label: "overdue tasks", value: counts.overdueTasks },
      ]
    : [];
  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        meta={data ? `${data.unread} unread` : undefined}
        actions={
          <Button
            variant="outline"
            disabled={!data?.unread || markRead.isPending}
            onClick={() => markRead.mutate({ all: true })}
          >
            Mark all as read
          </Button>
        }
      />
      {counts && (
        <section
          aria-label="Pending actions"
          className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-border bg-card px-4 py-3"
        >
          <h2 className="font-sans text-body-sm font-medium">Pending actions</h2>
          {pending.map((p) => (
            <span key={p.label} className="text-body-sm text-muted-foreground">
              <span
                className={cn(
                  "mr-1 font-mono font-medium",
                  p.value > 0 ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {p.value}
              </span>
              {p.label}
            </span>
          ))}
          <Link href="/dashboard" className="ml-auto text-body-sm text-primary hover:underline">
            Open dashboard
          </Link>
        </section>
      )}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {isError ? (
          <ErrorState
            className="border-0"
            message={errorMessage(error)}
            onRetry={() => void refetch()}
          />
        ) : isLoading || !data ? (
          <RowsSkeleton rows={5} />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="No notifications yet"
            description="Client uploads, opened signing links and signatures appear here."
          />
        ) : (
          <ul className="divide-y divide-border" aria-label="Notifications">
            {data.items.map((n) => (
              <li key={n.id}>
                <Link
                  href={n.href}
                  onClick={() => !n.readAt && markRead.mutate({ ids: [n.id] })}
                  className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span
                    aria-hidden
                    className={cn(
                      "mt-2 size-2 shrink-0 rounded-full",
                      n.readAt ? "bg-border" : "bg-primary",
                    )}
                  />
                  <span className="min-w-0">
                    <span className={cn("block", !n.readAt && "font-medium")}>
                      {n.title}
                      {!n.readAt && <span className="sr-only"> (unread)</span>}
                    </span>
                    <span className="block font-mono text-label text-muted-foreground">
                      {n.matterReference} · {formatDateTime(n.createdAt)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
