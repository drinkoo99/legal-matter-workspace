"use client";

import {
  Bell,
  Building2,
  ChevronDown,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  ScrollText,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { AdminProvider } from "./admin-context";
import { BreadcrumbProvider, Breadcrumbs } from "./breadcrumbs";
import { GlobalSearch } from "./global-search";
import { useSignOut } from "./use-sign-out";

import type { ShellAdmin } from "./admin-context";

type NavItem = { label: string; href: string; icon: LucideIcon; milestone?: string };

const NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "Matters", href: "/matters", icon: FolderOpen },
  { label: "Clients", href: "/clients", icon: Building2 },
  // Sections delivered in later milestones are shown as "Soon", never as broken links.
  { label: "Documents", href: "/documents", icon: FileText, milestone: "Soon" },
  { label: "Notifications", href: "/notifications", icon: Bell, milestone: "Soon" },
];

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function Wordmark() {
  return (
    <Link
      href="/dashboard"
      className="flex items-center gap-2.5 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    >
      <span className="flex size-8 items-center justify-center rounded-md border border-border text-primary">
        <ScrollText aria-hidden className="size-4.5" />
      </span>
      <span className="leading-tight">
        <span className="block font-heading text-[1.0625rem] font-medium text-foreground">
          Docket
        </span>
        <span className="block text-label text-muted-foreground">Vale &amp; Hart LLP</span>
      </span>
    </Link>
  );
}

const EMAIL_LOG: NavItem = { label: "Email log", href: "/emails", icon: Mail };

function NavList({ onNavigate, demoMode }: { onNavigate?: () => void; demoMode: boolean }) {
  const pathname = usePathname();
  const items = demoMode ? [...NAV, EMAIL_LOG] : NAV;
  return (
    <nav aria-label="Main" className="px-3">
      <ul className="space-y-1">
        {items.map((item) => {
          const Icon = item.icon;
          if (item.milestone) {
            return (
              <li key={item.href}>
                <span
                  aria-disabled="true"
                  className="flex h-9 cursor-default items-center gap-3 rounded-md px-3 text-body-sm text-muted-foreground/70"
                >
                  <Icon aria-hidden className="size-4" />
                  <span className="flex-1">{item.label}</span>
                  <span className="rounded-sm bg-muted px-1.5 font-mono text-label text-muted-foreground">
                    {item.milestone}
                  </span>
                </span>
              </li>
            );
          }
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-9 items-center gap-3 rounded-md px-3 text-body-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                  active
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                    : "text-sidebar-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <Icon aria-hidden className="size-4" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function ProfileCard({ admin }: { admin: ShellAdmin }) {
  const { signOut, pending } = useSignOut();
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border px-3 py-2.5">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-label font-medium text-primary-foreground"
      >
        {initials(admin.name)}
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="block truncate text-body-sm font-medium">{admin.name}</span>
        <span className="block text-label text-muted-foreground">Administrator</span>
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={signOut}
            disabled={pending}
            aria-label="Sign out"
          >
            <LogOut />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Sign out</TooltipContent>
      </Tooltip>
    </div>
  );
}

function SidebarContent({
  admin,
  onNavigate,
  demoMode,
}: {
  admin: ShellAdmin;
  onNavigate?: () => void;
  demoMode: boolean;
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center border-b border-sidebar-border px-5">
        <Wordmark />
      </div>
      <div className="flex-1 overflow-y-auto py-4">
        <NavList onNavigate={onNavigate} demoMode={demoMode} />
      </div>
      <div className="border-t border-sidebar-border p-3">
        <ProfileCard admin={admin} />
      </div>
    </div>
  );
}

function ProfileMenu({ admin }: { admin: ShellAdmin }) {
  const { signOut, pending } = useSignOut();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-1.5 px-1.5" aria-label={`Account: ${admin.name}`}>
          <span
            aria-hidden
            className="flex size-7 items-center justify-center rounded-full bg-primary text-label font-medium text-primary-foreground"
          >
            {initials(admin.name)}
          </span>
          <ChevronDown aria-hidden className="size-4 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-body-sm font-medium text-foreground">{admin.name}</span>
          <span className="block truncate text-label text-muted-foreground">{admin.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={pending} onSelect={() => void signOut()}>
          <LogOut aria-hidden /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({
  admin,
  demoMode = false,
  children,
}: {
  admin: ShellAdmin;
  demoMode?: boolean;
  children: ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <AdminProvider admin={admin}>
      <BreadcrumbProvider>
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Skip to content
        </a>
        <div className="min-h-screen lg:pl-60">
          <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-sidebar-border bg-sidebar lg:block">
            <SidebarContent admin={admin} demoMode={demoMode} />
          </aside>
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetContent side="left" className="w-72 bg-sidebar p-0" showCloseButton={false}>
              <SheetTitle className="sr-only">Navigation</SheetTitle>
              <SheetDescription className="sr-only">Docket main navigation</SheetDescription>
              <SidebarContent
                admin={admin}
                demoMode={demoMode}
                onNavigate={() => setMenuOpen(false)}
              />
            </SheetContent>
          </Sheet>

          <header className="sticky top-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-4 py-2 sm:h-14 sm:flex-nowrap sm:px-6 sm:py-0 lg:px-8">
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              aria-label="Open navigation"
              onClick={() => setMenuOpen(true)}
            >
              <Menu />
            </Button>
            <div className="min-w-0 flex-1">
              <Breadcrumbs />
            </div>
            <div className="order-last basis-full sm:order-none sm:basis-auto md:w-72">
              <GlobalSearch />
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-disabled="true"
                  aria-label="Notifications (available in a later release)"
                  className="cursor-default opacity-60 hover:bg-transparent"
                  onClick={(event) => event.preventDefault()}
                >
                  <Bell />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Notifications arrive in a later release</TooltipContent>
            </Tooltip>
            <ProfileMenu admin={admin} />
          </header>

          <main
            id="main"
            className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8"
          >
            {children}
          </main>
        </div>
      </BreadcrumbProvider>
    </AdminProvider>
  );
}
