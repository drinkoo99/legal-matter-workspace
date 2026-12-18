"use client";

import { Building2, Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/app/states";
import { ArchivedBadge } from "@/components/app/status";
import { useDebounced } from "@/components/app/use-debounced";
import { Button } from "@/components/ui/button";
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
import { formatDate } from "@/lib/format";
import { type ClientListParams, useClients } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { ClientFormDialog } from "./client-form-dialog";

const PAGE_SIZE = 20;
const SORTS = [
  ["name", "Name (A–Z)"],
  ["updated", "Recently updated"],
  ["created", "Newest"],
] as const;

export function ClientsView() {
  useBreadcrumbs([{ label: "Clients" }]);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const debounced = useDebounced(search.trim(), 300);

  const set = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (!("page" in changes)) next.delete("page");
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  useEffect(() => {
    if (debounced !== (searchParams.get("q") ?? "")) set({ q: debounced || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the debounced text
  }, [debounced]);

  const params: ClientListParams & { pageSize: number } = {
    q: searchParams.get("q") || undefined,
    archived: searchParams.get("archived") === "true" ? "true" : undefined,
    sort: searchParams.get("sort") || undefined,
    page: Number(searchParams.get("page")) || 1,
    pageSize: PAGE_SIZE,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useClients(params);
  const showingArchived = params.archived === "true";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clients"
        meta={data ? `${data.total} ${showingArchived ? "archived" : "active"}` : undefined}
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus /> New client
          </Button>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center" role="search">
        <div className="relative flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Search clients by name, contact or email"
            placeholder="Search by name, contact or email"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={params.sort ?? "name"}
          onValueChange={(sort) => set({ sort: sort === "name" ? undefined : sort })}
        >
          <SelectTrigger aria-label="Sort clients" className="w-full sm:w-52">
            <span className="text-muted-foreground">Sort:</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <label className="flex h-9 items-center gap-2 rounded-md border border-border bg-card px-3 text-body-sm">
          <Switch
            checked={showingArchived}
            onCheckedChange={(checked) => set({ archived: checked ? "true" : undefined })}
          />
          Archived
        </label>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {isError ? (
          <ErrorState
            className="border-0"
            message={errorMessage(error)}
            onRetry={() => void refetch()}
          />
        ) : isLoading || !data ? (
          <RowsSkeleton rows={6} />
        ) : data.items.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={
              params.q
                ? "No clients match this search"
                : showingArchived
                  ? "No archived clients"
                  : "No clients yet"
            }
            description={params.q ? "Try a different name, contact or email." : undefined}
            action={
              !params.q && !showingArchived ? (
                <Button size="sm" onClick={() => setCreating(true)}>
                  <Plus /> New client
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table
                className={cn("w-full text-left", isFetching && "opacity-70 transition-opacity")}
              >
                <caption className="sr-only">Clients</caption>
                <thead className="border-b border-border text-body-sm text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Client
                    </th>
                    <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">
                      Contact
                    </th>
                    <th scope="col" className="hidden px-4 py-3 font-medium lg:table-cell">
                      Email
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      Active matters
                    </th>
                    <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                      Updated
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.items.map((c) => (
                    <tr key={c.id} className="transition-colors hover:bg-muted/50">
                      <td className="px-4 py-3.5">
                        <span className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/clients/${c.id}`}
                            className="font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                          >
                            {c.name}
                          </Link>
                          {c.archivedAt && <ArchivedBadge />}
                        </span>
                        <span className="block text-body-sm text-muted-foreground md:hidden">
                          {c.contactName}
                        </span>
                      </td>
                      <td className="hidden px-4 py-3.5 md:table-cell">
                        <span className="block">{c.contactName}</span>
                        {c.contactTitle && (
                          <span className="block text-body-sm text-muted-foreground">
                            {c.contactTitle}
                          </span>
                        )}
                      </td>
                      <td className="hidden px-4 py-3.5 text-body-sm text-muted-foreground lg:table-cell">
                        {c.email}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-label">
                        {c.activeMatters}
                      </td>
                      <td className="hidden px-4 py-3.5 font-mono text-label whitespace-nowrap text-muted-foreground sm:table-cell">
                        {formatDate(c.updatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              noun={data.total === 1 ? "client" : "clients"}
              onPage={(page) => set({ page: String(page) })}
            />
          </>
        )}
      </div>

      <ClientFormDialog open={creating} onOpenChange={setCreating} />
    </div>
  );
}
