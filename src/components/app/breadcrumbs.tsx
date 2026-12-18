"use client";

import Link from "next/link";
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useContext,
  useEffect,
  useState,
} from "react";
import { cn } from "@/lib/utils";

export type Crumb = { label: string; href?: string; mono?: boolean };

const CrumbContext = createContext<{
  crumbs: Crumb[];
  setCrumbs: Dispatch<SetStateAction<Crumb[]>>;
} | null>(null);

export function BreadcrumbProvider({ children }: { children: ReactNode }) {
  const [crumbs, setCrumbs] = useState<Crumb[]>([]);
  return <CrumbContext value={{ crumbs, setCrumbs }}>{children}</CrumbContext>;
}

/** Sets the top-bar breadcrumb for the current page. */
export function useBreadcrumbs(crumbs: Crumb[]) {
  const context = useContext(CrumbContext);
  const serialized = JSON.stringify(crumbs);
  useEffect(() => {
    context?.setCrumbs(JSON.parse(serialized) as Crumb[]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the serialized value
  }, [serialized]);
}

export function Breadcrumbs() {
  const context = useContext(CrumbContext);
  const crumbs = context?.crumbs ?? [];
  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-body-sm">
        {crumbs.map((crumb, i) => {
          const last = i === crumbs.length - 1;
          return (
            <li
              key={`${crumb.label}-${i}`}
              className={cn("flex min-w-0 items-center gap-1.5", !last && "hidden sm:flex")}
            >
              {crumb.href && !last ? (
                <Link
                  href={crumb.href}
                  className="truncate text-muted-foreground hover:text-foreground"
                >
                  {crumb.label}
                </Link>
              ) : (
                <span
                  aria-current={last ? "page" : undefined}
                  className={cn(
                    "truncate",
                    last ? "font-medium text-foreground" : "text-muted-foreground",
                    crumb.mono && "font-mono text-label",
                  )}
                >
                  {crumb.label}
                </span>
              )}
              {!last && (
                <span aria-hidden className="text-border-strong">
                  /
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
