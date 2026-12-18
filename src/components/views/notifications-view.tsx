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
import { useNotifications } from "@/lib/queries";
import { cn } from "@/lib/utils";

export function NotificationsView() {
  useBreadcrumbs([{ label: "Notifications" }]);
  const { data, isLoading, isError, error, refetch } = useNotifications();
  const markRead = useMarkRead();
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
            description="Client uploads and signatures appear here."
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
