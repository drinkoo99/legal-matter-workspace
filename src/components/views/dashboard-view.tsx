"use client";

import { ArrowRight, CalendarClock, CheckCircle2, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useAdmin } from "@/components/app/admin-context";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { SectionHeading } from "@/components/app/page-header";
import { TimelineDot } from "@/components/app/timeline-dot";
import { EmptyState, ErrorState } from "@/components/app/states";
import { MatterStatusBadge } from "@/components/app/status";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { describeActivity } from "@/lib/activity-text";
import { errorMessage } from "@/lib/api-client";
import { daysBetween } from "@/lib/dates";
import { APP_TIME_ZONE, formatDateTime, formatDay } from "@/lib/format";
import { type DashboardData, useDashboard } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { MatterFormDialog } from "./matter-form-dialog";

function greeting(): string {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: APP_TIME_ZONE,
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date()),
  );
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

export function DashboardView() {
  useBreadcrumbs([{ label: "Dashboard" }]);
  const admin = useAdmin();
  const { data, isLoading, isError, error, refetch } = useDashboard();
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-4 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="h-4 font-mono text-label text-muted-foreground">
            {data ? formatDay(data.today) : <Skeleton className="h-4 w-24" />}
          </div>
          <h1 className="text-headline sm:text-display" suppressHydrationWarning>
            {greeting()}, {admin.name.split(" ")[0]}
          </h1>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus /> New matter
        </Button>
      </header>

      {isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : (
        <>
          <Stats data={data} loading={isLoading} />
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="min-w-0 space-y-8 lg:col-span-8">
              <NeedsAttention data={data} loading={isLoading} />
              <SigningInProgress data={data} loading={isLoading} />
              <RecentMatters data={data} loading={isLoading} />
            </div>
            <div className="min-w-0 space-y-8 lg:col-span-4">
              <UpcomingDates data={data} loading={isLoading} />
              <RecentActivity data={data} loading={isLoading} />
            </div>
          </div>
        </>
      )}
      <MatterFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

type SectionProps = { data?: DashboardData; loading: boolean };

function Stats({ data, loading }: SectionProps) {
  const tiles = [
    { label: "Open matters", value: data?.counts.openMatters, href: "/matters?status=OPEN" },
    { label: "Needs review", value: data?.counts.needsReview, attention: true },
    { label: "Awaiting signature", value: data?.counts.awaitingSignature },
    { label: "Deadlines this week", value: data?.counts.deadlinesThisWeek },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      {tiles.map((tile) => (
        // Each term/value pair sits in a <div> (valid inside <dl>); a linked tile stretches its
        // link over the whole card so the card stays clickable.
        <div
          key={tile.label}
          className={cn(
            "rounded-lg border border-border bg-card px-4 py-3.5",
            tile.href &&
              "relative transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-border-strong",
          )}
        >
          <dt className="text-body-sm text-muted-foreground">
            {tile.href ? (
              <Link
                href={tile.href}
                className="after:absolute after:inset-0 focus-visible:outline-none"
              >
                {tile.label}
              </Link>
            ) : (
              tile.label
            )}
          </dt>
          <dd
            className={cn(
              "mt-1 font-heading text-headline",
              tile.attention && (tile.value ?? 0) > 0 && "text-status-warning",
            )}
          >
            {loading ? <Skeleton className="h-8 w-10" /> : tile.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div
      className="divide-y divide-border rounded-lg border border-border bg-card"
      aria-busy="true"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2 px-4 py-3.5">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  );
}

function NeedsAttention({ data, loading }: SectionProps) {
  return (
    <section aria-labelledby="attention-heading">
      <SectionHeading id="attention-heading" title="Needs attention" />
      {loading || !data ? (
        <ListSkeleton />
      ) : data.overdueTasks.length === 0 && data.reviews.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={CheckCircle2}
            title="Nothing needs attention"
            description="Client submissions to review and overdue tasks appear here."
          />
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {data.reviews.map((r) => (
            <li key={r.id}>
              <Link
                href={`/matters/${r.matter.id}`}
                className="flex items-center justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{r.title}</span>
                    <Badge variant="warning">Needs review</Badge>
                  </span>
                  <span className="mt-0.5 block text-body-sm text-muted-foreground">
                    <span className="font-mono text-label">{r.matter.reference}</span> ·{" "}
                    {r.matter.clientName}
                    {r.submittedAt && <> · Submitted {formatDateTime(r.submittedAt)}</>}
                  </span>
                </span>
                <span className="shrink-0 text-body-sm font-medium text-primary">Review</span>
              </Link>
            </li>
          ))}
          {data.overdueTasks.map((task) => (
            <li key={task.id}>
              <Link
                href={`/matters/${task.matter.id}`}
                className="block px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{task.title}</span>
                  <Badge variant="warning">Overdue</Badge>
                </span>
                <span className="mt-0.5 block text-body-sm text-muted-foreground">
                  <span className="font-mono text-label">{task.matter.reference}</span> ·{" "}
                  {task.matter.client.name}
                  {task.dueOn && <> · Due {formatDay(task.dueOn)}</>}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RecentMatters({ data, loading }: SectionProps) {
  return (
    <section aria-labelledby="recent-matters-heading">
      <SectionHeading
        id="recent-matters-heading"
        title="Recently updated"
        action={
          <Link href="/matters" className="text-body-sm font-medium text-primary hover:underline">
            All matters
          </Link>
        }
      />
      {loading || !data ? (
        <ListSkeleton />
      ) : data.recentMatters.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState
            icon={CalendarClock}
            title="No matters yet"
            description="Open a matter to get started."
          />
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {data.recentMatters.map((m) => (
            <li key={m.id}>
              <Link
                href={`/matters/${m.id}`}
                className="flex items-center justify-between gap-4 px-4 py-3.5 transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{m.title}</span>
                  <span className="block truncate text-body-sm text-muted-foreground">
                    <span className="font-mono text-label">{m.reference}</span> · {m.client.name}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <MatterStatusBadge status={m.status} />
                  <span className="hidden font-mono text-label text-muted-foreground sm:inline">
                    {formatDateTime(m.updatedAt)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UpcomingDates({ data, loading }: SectionProps) {
  return (
    <section aria-labelledby="upcoming-heading">
      <SectionHeading id="upcoming-heading" title="Upcoming dates" />
      {loading || !data ? (
        <ListSkeleton />
      ) : data.upcomingDates.length === 0 ? (
        <div className="rounded-lg border border-border bg-card">
          <EmptyState icon={CalendarClock} title="No upcoming dates" />
        </div>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {data.upcomingDates.map((k) => {
            const soon = k.isDeadline && daysBetween(data.today, k.date) <= 7;
            return (
              <li key={k.id}>
                <Link
                  href={`/matters/${k.matter.id}`}
                  className="block px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
                >
                  <span className="flex items-baseline justify-between gap-3 font-mono text-label">
                    <span className={soon ? "text-status-warning" : "text-foreground"}>
                      {formatDay(k.date)}
                    </span>
                    <span className="text-muted-foreground">{k.matter.reference}</span>
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 block text-body-sm",
                      soon ? "text-status-warning" : "text-muted-foreground",
                    )}
                  >
                    {k.label}
                    {k.isDeadline && <span className="sr-only"> (deadline)</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function RecentActivity({ data, loading }: SectionProps) {
  return (
    <section aria-labelledby="activity-heading">
      <SectionHeading id="activity-heading" title="Recent activity" />
      {loading || !data ? (
        <ListSkeleton rows={4} />
      ) : data.activity.length === 0 ? (
        <p className="text-body-sm text-muted-foreground">No activity yet.</p>
      ) : (
        <ol className="space-y-4">
          {data.activity.map((event) => (
            <li key={event.id} className="relative pl-5">
              <TimelineDot type={event.type} />
              <Link
                href={`/matters/${event.matter.id}`}
                className="text-body-sm hover:underline focus-visible:underline focus-visible:outline-none"
              >
                {describeActivity(event)}
              </Link>
              <p className="mt-0.5 font-mono text-label text-muted-foreground">
                {event.matter.reference} · {formatDateTime(event.createdAt)}
              </p>
            </li>
          ))}
        </ol>
      )}
      <Link
        href="/matters"
        className="mt-4 inline-flex items-center gap-1 text-body-sm font-medium text-primary hover:underline"
      >
        Go to matters <ArrowRight aria-hidden className="size-4" />
      </Link>
    </section>
  );
}

const SIGNING_BADGE = {
  SENT: { label: "Sent", variant: "neutral" },
  VIEWED: { label: "Viewed", variant: "info" },
  STARTED: { label: "Started", variant: "progress" },
} as const;

function SigningInProgress({ data, loading }: SectionProps) {
  if (!loading && data && data.signing.length === 0) return null;
  return (
    <section aria-labelledby="signing-heading">
      <SectionHeading id="signing-heading" title="Signatures in progress" />
      {loading || !data ? (
        <ListSkeleton rows={2} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full text-left">
            <caption className="sr-only">Signatures in progress</caption>
            <thead className="border-b border-border text-body-sm text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Document
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                  Matter
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Signer
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Status
                </th>
                <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">
                  Last activity
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.signing.map((s) => {
                const badge =
                  SIGNING_BADGE[s.status as keyof typeof SIGNING_BADGE] ?? SIGNING_BADGE.SENT;
                return (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <Link
                        href={`/matters/${s.matter.id}`}
                        className="font-medium hover:underline"
                      >
                        {s.documentTitle}
                      </Link>
                      <span className="text-muted-foreground"> · v{s.versionNumber}</span>
                    </td>
                    <td className="hidden px-4 py-3 font-mono text-label sm:table-cell">
                      {s.matter.reference}
                    </td>
                    <td className="px-4 py-3 text-body-sm">{s.signerName}</td>
                    <td className="px-4 py-3">
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </td>
                    <td className="hidden px-4 py-3 font-mono text-label whitespace-nowrap text-muted-foreground md:table-cell">
                      {s.lastActivity ? formatDateTime(s.lastActivity) : "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
