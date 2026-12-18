"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FolderOpen,
  MoreHorizontal,
  Plus,
  Search,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { ArchivedBadge, MatterStatusBadge, PriorityLabel } from "@/components/app/status";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/app/states";
import { useDebounced } from "@/components/app/use-debounced";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { errorMessage } from "@/lib/api-client";
import { daysBetween, todayIso } from "@/lib/dates";
import {
  MATTER_PRIORITIES,
  MATTER_PRIORITY_LABEL,
  MATTER_STATUSES,
  MATTER_STATUS_LABEL,
  type MatterSort,
} from "@/lib/domain";
import { formatDate, formatDay } from "@/lib/format";
import { type MatterListParams, useMatters } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { MatterArchiveAction } from "./matter-archive-action";
import { MatterFormDialog } from "./matter-form-dialog";

const PAGE_SIZE = 20;

/** Filter state lives in the URL, so a filtered list can be bookmarked, shared and reloaded. */
function useUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const get = (key: string) => params.get(key) ?? "";
  const set = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  return { get, set };
}

export function MattersView() {
  useBreadcrumbs([{ label: "Matters" }]);
  const { get, set } = useUrlState();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(get("q"));
  const debounced = useDebounced(search.trim(), 300);
  const today = todayIso();

  useEffect(() => {
    if (debounced !== get("q")) set({ q: debounced || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the debounced text
  }, [debounced]);

  const params: MatterListParams = {
    q: get("q") || undefined,
    status: get("status") || undefined,
    priority: get("priority") || undefined,
    practiceArea: get("practiceArea") || undefined,
    archived: get("archived") === "true" ? "true" : undefined,
    sort: get("sort") || undefined,
    dir: get("dir") || undefined,
    page: Number(get("page")) || 1,
    pageSize: PAGE_SIZE,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useMatters(params);
  const filtered = Boolean(
    params.q || params.status || params.priority || params.practiceArea || params.archived,
  );

  const sortBy = (sort: MatterSort) => {
    const current = (params.sort ?? "updated") as MatterSort;
    const dir = current === sort ? (params.dir === "asc" ? "desc" : "asc") : undefined;
    set({ sort, dir });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Matters"
        meta={data ? `${data.openCount} open` : undefined}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New matter
          </Button>
        }
      />

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center" role="search">
        <div className="relative flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Search matters by reference, title or client"
            placeholder="Search by reference, title or client"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap sm:items-center">
          <FilterSelect
            label="Status"
            value={params.status}
            options={MATTER_STATUSES.map((s) => [s, MATTER_STATUS_LABEL[s]])}
            onChange={(status) => set({ status })}
          />
          <FilterSelect
            label="Priority"
            value={params.priority}
            options={MATTER_PRIORITIES.map((p) => [p, MATTER_PRIORITY_LABEL[p]])}
            onChange={(priority) => set({ priority })}
          />
          <FilterSelect
            label="Practice area"
            value={params.practiceArea}
            options={(data?.practiceAreas ?? []).map((a) => [a, a])}
            onChange={(practiceArea) => set({ practiceArea })}
          />
          <label className="flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-body-sm">
            <Switch
              checked={params.archived === "true"}
              onCheckedChange={(checked) => set({ archived: checked ? "true" : undefined })}
            />
            Show archived
          </label>
        </div>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {isError ? (
          <ErrorState
            className="border-0"
            message={errorMessage(error)}
            onRetry={() => void refetch()}
          />
        ) : isLoading || !data ? (
          <RowsSkeleton rows={8} />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={FolderOpen}
            title={filtered ? "No matters match these filters" : "No matters yet"}
            description={
              filtered
                ? "Try a different search or clear the filters."
                : "Open the firm's first matter."
            }
            action={
              filtered ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    set({
                      q: undefined,
                      status: undefined,
                      priority: undefined,
                      practiceArea: undefined,
                      archived: undefined,
                    });
                  }}
                >
                  Clear filters
                </Button>
              ) : (
                <Button size="sm" onClick={() => setCreating(true)}>
                  <Plus /> New matter
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table
                className={cn("w-full text-left", isFetching && "opacity-70 transition-opacity")}
              >
                <caption className="sr-only">Matters</caption>
                <thead className="border-b border-border text-body-sm text-muted-foreground">
                  <tr>
                    <SortHeader
                      label="Reference"
                      sort="reference"
                      params={params}
                      onSort={sortBy}
                      className="hidden sm:table-cell"
                    />
                    <SortHeader label="Matter" sort="title" params={params} onSort={sortBy} />
                    <SortHeader
                      label="Client"
                      sort="client"
                      params={params}
                      onSort={sortBy}
                      className="hidden md:table-cell"
                    />
                    <th scope="col" className="px-4 py-3 font-medium">
                      Status
                    </th>
                    <SortHeader
                      label="Priority"
                      sort="priority"
                      params={params}
                      onSort={sortBy}
                      className="hidden lg:table-cell"
                    />
                    <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                      Deadline
                    </th>
                    <SortHeader
                      label="Updated"
                      sort="updated"
                      params={params}
                      onSort={sortBy}
                      className="hidden xl:table-cell"
                    />
                    <th scope="col" className="w-12 px-2 py-3">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.items.map((m) => {
                    const due = m.nextDeadline ? daysBetween(today, m.nextDeadline.date) : null;
                    return (
                      <tr key={m.id} className="group transition-colors hover:bg-muted/50">
                        <td className="hidden px-4 py-3.5 font-mono text-label whitespace-nowrap sm:table-cell">
                          {m.reference}
                        </td>
                        <td className="px-4 py-3.5">
                          <Link
                            href={`/matters/${m.id}`}
                            className="font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                          >
                            {m.title}
                          </Link>
                          <span className="block font-mono text-label text-muted-foreground sm:hidden">
                            {m.reference}
                          </span>
                          <span className="block text-body-sm text-muted-foreground md:hidden">
                            {m.client.name}
                          </span>
                        </td>
                        <td className="hidden px-4 py-3.5 text-muted-foreground md:table-cell">
                          {m.client.name}
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="flex flex-wrap gap-1.5">
                            <MatterStatusBadge status={m.status} />
                            {m.archivedAt && <ArchivedBadge />}
                          </span>
                        </td>
                        <td className="hidden px-4 py-3.5 lg:table-cell">
                          <PriorityLabel priority={m.priority} />
                        </td>
                        <td className="hidden px-4 py-3.5 font-mono text-label whitespace-nowrap sm:table-cell">
                          {m.nextDeadline ? (
                            <span
                              title={m.nextDeadline.label}
                              className={
                                due !== null && due <= 7 ? "text-status-warning" : undefined
                              }
                            >
                              {formatDay(m.nextDeadline.date)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="hidden px-4 py-3.5 font-mono text-label whitespace-nowrap text-muted-foreground xl:table-cell">
                          {formatDate(m.updatedAt)}
                        </td>
                        <td className="px-2 py-3.5 text-right">
                          <RowMenu id={m.id} title={m.title} archived={Boolean(m.archivedAt)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              noun={data.total === 1 ? "matter" : "matters"}
              onPage={(page) => set({ page: String(page) })}
            />
          </>
        )}
      </div>

      <MatterFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value?: string;
  options: [string, string][];
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Select value={value ?? "all"} onValueChange={(v) => onChange(v === "all" ? undefined : v)}>
      <SelectTrigger aria-label={`Filter by ${label.toLowerCase()}`} className="w-full sm:w-auto">
        <span className="text-muted-foreground">{label}:</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All</SelectItem>
        {options.map(([v, text]) => (
          <SelectItem key={v} value={v}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function SortHeader({
  label,
  sort,
  params,
  onSort,
  className,
}: {
  label: string;
  sort: MatterSort;
  params: MatterListParams;
  onSort: (sort: MatterSort) => void;
  className?: string;
}) {
  const active = (params.sort ?? "updated") === sort;
  const defaultDir =
    sort === "updated" || sort === "priority" || sort === "opened" ? "desc" : "asc";
  const dir = active ? (params.dir ?? defaultDir) : undefined;
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th
      scope="col"
      className={cn("px-4 py-3 font-medium", className)}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(sort)}
        className="inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {label}
        <Icon aria-hidden className={cn("size-3.5", !active && "opacity-50")} />
      </button>
    </th>
  );
}

function RowMenu({ id, title, archived }: { id: string; title: string; archived: boolean }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${title}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/matters/${id}`}>Open workspace</Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            variant={archived ? "default" : "destructive"}
            onSelect={() => setConfirming(true)}
          >
            {archived ? "Restore matter" : "Archive matter"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <MatterArchiveAction
        matterId={id}
        title={title}
        archived={archived}
        open={confirming}
        onOpenChange={setConfirming}
      />
    </>
  );
}
