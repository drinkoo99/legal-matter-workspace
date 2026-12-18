"use client";

import { useState } from "react";
import { SectionHeading } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeActivity } from "@/lib/activity-text";
import { errorMessage } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { useMatterActivity } from "@/lib/queries";
import { TimelineDot } from "@/components/app/timeline-dot";

const INITIAL = 8;

export function ActivityTimeline({ matterId }: { matterId: string }) {
  const [expanded, setExpanded] = useState(false);
  const { data, isLoading, isError, error, refetch } = useMatterActivity(matterId);
  const items = data?.items ?? [];
  const visible = expanded ? items : items.slice(0, INITIAL);
  return (
    <section aria-labelledby="timeline-heading">
      <SectionHeading id="timeline-heading" title="Activity timeline" />
      {isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      ) : items.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <>
          <ol className="space-y-4">
            {visible.map((event) => (
              <li key={event.id} className="relative pl-5">
                <TimelineDot type={event.type} />
                <p className="text-body-sm">{describeActivity(event)}</p>
                <p className="mt-0.5 font-mono text-label text-muted-foreground">
                  {formatDateTime(event.createdAt)}
                </p>
              </li>
            ))}
          </ol>
          {items.length > INITIAL && (
            <Button
              variant="link"
              size="sm"
              className="mt-3 h-auto px-0"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "Show less" : `Show all ${items.length} events`}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
