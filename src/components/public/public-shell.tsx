import { ScrollText } from "lucide-react";
import type { ReactNode } from "react";

/** Frame of the client-facing pages (no account, no app navigation). */
export function PublicShell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div
          className={`mx-auto flex h-14 items-center gap-2.5 px-4 ${wide ? "max-w-6xl" : "max-w-xl"}`}
        >
          <span className="flex size-8 items-center justify-center rounded-md border border-border text-primary">
            <ScrollText aria-hidden className="size-4" />
          </span>
          <span className="leading-tight">
            <span className="block font-heading text-[1.0625rem] text-foreground">
              Vale &amp; Hart LLP
            </span>
            <span className="block text-label text-muted-foreground">Secure document portal</span>
          </span>
        </div>
      </header>
      <main className={`mx-auto px-4 py-6 sm:py-10 ${wide ? "max-w-6xl" : "max-w-xl"}`}>
        {children}
      </main>
      <footer className="pb-8 text-center text-label text-muted-foreground">
        This page is private to you. Please do not forward the link.
      </footer>
    </div>
  );
}

/** A full-page message for link states (expired, revoked, done…). */
export function LinkMessage({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-card px-6 py-10 text-center">
      <div className="mx-auto mb-4 flex size-11 items-center justify-center rounded-full bg-muted">
        {icon}
      </div>
      <h1 className="text-headline">{title}</h1>
      <div className="mx-auto mt-2 max-w-sm text-body-sm text-muted-foreground">{children}</div>
    </div>
  );
}
