import { redirect } from "next/navigation";
import { type ReactNode, Suspense } from "react";
import { AppShell } from "@/components/app/app-shell";
import { Providers } from "@/components/app/providers";
import { getCurrentAdmin } from "@/server/auth/current-admin";

// Every page in this group requires a valid admin session, checked in the database on each
// request. (The proxy only redirects requests without a cookie early; it is not the boundary.)
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Providers>
      <Suspense fallback={<ShellFallback />}>
        <AuthenticatedShell>{children}</AuthenticatedShell>
      </Suspense>
    </Providers>
  );
}

async function AuthenticatedShell({ children }: { children: ReactNode }) {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/login");
  return (
    <AppShell
      admin={{ name: admin.name, email: admin.email }}
      demoMode={process.env.DEMO_MODE === "true"}
    >
      {children}
    </AppShell>
  );
}

function ShellFallback() {
  return (
    <div className="min-h-screen lg:pl-60" aria-busy="true" aria-label="Loading Docket">
      <div className="fixed inset-y-0 left-0 hidden w-60 border-r border-border bg-card lg:block" />
      <div className="h-14 border-b border-border bg-card" />
    </div>
  );
}
