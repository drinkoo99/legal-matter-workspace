"use client";

import { Building2, FileText, FolderOpen, Loader2, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { useSearch } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useDebounced } from "./use-debounced";

type Result = {
  key: string;
  href: string;
  title: string;
  detail: string;
  kind: "matter" | "client" | "document";
};

/** Top-bar search across matters and clients (server-side). Ctrl/⌘+K focuses it. */
export function GlobalSearch() {
  const router = useRouter();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = useDebounced(value.trim(), 250);
  const { data, isFetching, isError } = useSearch(q);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results: Result[] =
    q.length >= 2 && data
      ? [
          ...data.matters.map((m) => ({
            key: `m-${m.id}`,
            href: `/matters/${m.id}`,
            title: m.title,
            detail: `${m.reference} · ${m.client.name}`,
            kind: "matter" as const,
          })),
          ...data.documents.map((d) => ({
            key: `d-${d.id}`,
            href: `/matters/${d.matter.id}`,
            title: d.title,
            detail: `Document · ${d.matter.reference}`,
            kind: "document" as const,
          })),
          ...data.clients.map((c) => ({
            key: `c-${c.id}`,
            href: `/clients/${c.id}`,
            title: c.name,
            detail: c.contactName,
            kind: "client" as const,
          })),
        ]
      : [];

  const go = (result: Result) => {
    setOpen(false);
    setValue("");
    inputRef.current?.blur();
    router.push(result.href);
  };

  const showPanel = open && value.trim().length >= 2;

  return (
    <div className="relative w-full sm:max-w-xs">
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label="Search matters, clients and documents"
        aria-expanded={showPanel}
        aria-controls={listId}
        aria-activedescendant={showPanel && results[active] ? `${listId}-${active}` : undefined}
        aria-autocomplete="list"
        placeholder="Search matters, clients, documents…"
        value={value}
        onChange={(event) => {
          setValue(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((i) => Math.min(i + 1, Math.max(results.length - 1, 0)));
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (event.key === "Enter" && results[active]) {
            event.preventDefault();
            go(results[active]);
          } else if (event.key === "Escape") {
            setOpen(false);
            inputRef.current?.blur();
          }
        }}
        className="h-9 w-full rounded-md border border-border bg-background pr-14 pl-9 text-body-sm placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      <kbd className="pointer-events-none absolute top-1/2 right-2 hidden -translate-y-1/2 rounded-sm border border-border bg-card px-1.5 font-mono text-label text-muted-foreground sm:block">
        Ctrl K
      </kbd>
      {showPanel && (
        <div className="absolute top-full right-0 left-0 z-50 mt-1 min-w-72 overflow-hidden rounded-lg border border-border bg-popover shadow-md">
          <ul
            id={listId}
            role="listbox"
            aria-label="Search results"
            className="max-h-80 overflow-y-auto py-1"
          >
            {results.map((result, i) => {
              const Icon =
                result.kind === "matter"
                  ? FolderOpen
                  : result.kind === "document"
                    ? FileText
                    : Building2;
              return (
                <li
                  key={result.key}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    go(result);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 px-3 py-2",
                    i === active && "bg-accent",
                  )}
                >
                  <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0">
                    <span className="block truncate text-body-sm font-medium">{result.title}</span>
                    <span className="block truncate font-mono text-label text-muted-foreground">
                      {result.detail}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
          {results.length === 0 && (
            <p
              className="flex items-center gap-2 px-3 py-3 text-body-sm text-muted-foreground"
              aria-live="polite"
            >
              {isFetching || q !== value.trim() ? (
                <>
                  <Loader2 aria-hidden className="size-4 animate-spin" /> Searching…
                </>
              ) : isError ? (
                "Search is unavailable right now."
              ) : (
                "No matters, clients or documents match."
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
