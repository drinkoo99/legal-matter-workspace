"use client";

import { FileText, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { EmptyState, ErrorState, RowsSkeleton } from "@/components/app/states";
import { useDebounced } from "@/components/app/use-debounced";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { errorMessage } from "@/lib/api-client";
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABEL } from "@/lib/domain";
import { formatDate } from "@/lib/format";
import { type DocumentIndexParams, useDocumentIndex } from "@/lib/queries";
import { cn } from "@/lib/utils";

/**
 * Every document of the firm's active matters in one searchable list (title, file name, matter
 * or client). Each row leads to its matter, where the document is previewed, versioned and signed.
 */
export function DocumentIndexView() {
  useBreadcrumbs([{ label: "Documents" }]);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const debounced = useDebounced(search.trim(), 300);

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

  useEffect(() => {
    if (debounced !== (params.get("q") ?? "")) set({ q: debounced || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the debounced text
  }, [debounced]);

  const query: DocumentIndexParams = {
    q: params.get("q") || undefined,
    category: params.get("category") || undefined,
    origin: params.get("origin") || undefined,
    page: Number(params.get("page")) || 1,
  };
  const { data, isLoading, isError, error, refetch, isFetching } = useDocumentIndex(query);
  const filtered = Boolean(query.q || query.category || query.origin);

  return (
    <div className="space-y-6">
      <PageHeader title="Documents" meta={data ? `${data.total} in active matters` : undefined}>
        <p className="text-body-sm text-muted-foreground">
          Find any document across the firm&apos;s matters. Open one to preview, version or sign it.
        </p>
      </PageHeader>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center" role="search">
        <div className="relative flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label="Search documents by title, file, matter or client"
            placeholder="Search by title, file, matter or client"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={query.category ?? "all"}
          onValueChange={(v) => set({ category: v === "all" ? undefined : v })}
        >
          <SelectTrigger aria-label="Filter by category" className="w-full sm:w-52">
            <span className="text-muted-foreground">Category:</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            {DOCUMENT_CATEGORIES.map((c) => (
              <SelectItem key={c} value={c}>
                {DOCUMENT_CATEGORY_LABEL[c]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={query.origin ?? "all"}
          onValueChange={(v) => set({ origin: v === "all" ? undefined : v })}
        >
          <SelectTrigger aria-label="Filter by source" className="w-full sm:w-44">
            <span className="text-muted-foreground">From:</span>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Anyone</SelectItem>
            <SelectItem value="FIRM">The firm</SelectItem>
            <SelectItem value="CLIENT">Clients</SelectItem>
          </SelectContent>
        </Select>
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
            icon={FileText}
            title={filtered ? "No documents match" : "No documents yet"}
            description={
              filtered
                ? "Try another search or clear the filters."
                : "Documents uploaded in a matter, or received from clients, appear here."
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table
                className={cn("w-full text-left", isFetching && "opacity-70 transition-opacity")}
              >
                <caption className="sr-only">Documents</caption>
                <thead className="border-b border-border text-body-sm text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Document
                    </th>
                    <th scope="col" className="hidden px-4 py-3 font-medium md:table-cell">
                      Matter
                    </th>
                    <th scope="col" className="hidden px-4 py-3 font-medium lg:table-cell">
                      Category
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Version
                    </th>
                    <th scope="col" className="hidden px-4 py-3 font-medium sm:table-cell">
                      Updated
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.items.map((d) => (
                    <tr key={d.id} className="transition-colors hover:bg-muted/50">
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2.5">
                          <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
                          <div className="min-w-0">
                            <Link
                              href={`/matters/${d.matter.id}`}
                              className="font-medium hover:underline focus-visible:underline focus-visible:outline-none"
                            >
                              {d.title}
                            </Link>
                            <p className="truncate text-label text-muted-foreground">
                              {d.current.fileName}
                              {d.origin === "CLIENT" && " · Client upload"}
                            </p>
                            <p className="font-mono text-label text-muted-foreground md:hidden">
                              {d.matter.reference}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="hidden px-4 py-3 md:table-cell">
                        <span className="block font-mono text-label">{d.matter.reference}</span>
                        <span className="block text-body-sm text-muted-foreground">
                          {d.matter.clientName}
                        </span>
                      </td>
                      <td className="hidden px-4 py-3 text-body-sm text-muted-foreground lg:table-cell">
                        {DOCUMENT_CATEGORY_LABEL[d.category]}
                      </td>
                      <td className="px-4 py-3">
                        <span className="flex flex-wrap items-center gap-2 font-mono text-label">
                          v{d.current.versionNumber}
                          {d.current.kind === "SIGNED" && <Badge variant="success">Signed</Badge>}
                        </span>
                      </td>
                      <td className="hidden px-4 py-3 font-mono text-label whitespace-nowrap text-muted-foreground sm:table-cell">
                        {formatDate(d.current.createdAt)}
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
              noun={data.total === 1 ? "document" : "documents"}
              onPage={(page) => set({ page: String(page) })}
            />
          </>
        )}
      </div>
    </div>
  );
}
