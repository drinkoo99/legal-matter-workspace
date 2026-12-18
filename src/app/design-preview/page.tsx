import type { Metadata } from "next";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { CircleCheck, Eye, FileText, Mail, PenLine, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Design preview" };

// Development-only reference for the Docket tokens (design/DESIGN_DECISIONS.md).
const palette = [
  { name: "Background", token: "bg-background", value: "#F9F8F5" },
  { name: "Surface", token: "bg-card", value: "#FFFFFF" },
  { name: "Primary text", token: "bg-foreground", value: "#111C2D" },
  { name: "Secondary text", token: "bg-muted-foreground", value: "#4A5565" },
  { name: "Border", token: "bg-border", value: "#E5E2DC" },
  { name: "Primary / active", token: "bg-primary", value: "#0D5C57" },
] as const;

const signatureStatuses = [
  { label: "Sent", variant: "neutral", icon: Mail },
  { label: "Viewed", variant: "info", icon: Eye },
  { label: "Started", variant: "progress", icon: PenLine },
  { label: "Signed", variant: "success", icon: CircleCheck },
  { label: "Expired", variant: "warning", icon: undefined },
  { label: "Revoked", variant: "danger", icon: undefined },
] as const;

const documentStatuses = [
  { label: "Current", variant: "neutral" },
  { label: "Awaiting signature", variant: "progress" },
  { label: "Needs review", variant: "warning" },
  { label: "Accepted", variant: "success-outline" },
  { label: "Signed", variant: "success" },
] as const;

const requestStatuses = [
  { label: "Requested", variant: "neutral" },
  { label: "Submitted", variant: "info" },
  { label: "Needs review", variant: "warning" },
  { label: "Changes requested", variant: "warning" },
  { label: "Accepted", variant: "success" },
] as const;

export default function DesignPreviewPage() {
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="mx-auto flex max-w-[1200px] flex-col gap-10 px-4 py-10 sm:px-8">
      <header className="flex flex-col gap-1 border-b border-border pb-6">
        <p className="font-mono text-label text-muted-foreground">Development only</p>
        <h1 className="text-display">Docket design tokens</h1>
        <p className="text-muted-foreground">
          Reference for the approved design system. Source: design/DESIGN_DECISIONS.md.
        </p>
      </header>

      <section aria-labelledby="colours" className="flex flex-col gap-4">
        <h2 id="colours" className="text-title">
          Colours
        </h2>
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {palette.map((colour) => (
            <li key={colour.name} className="flex flex-col gap-2">
              <span className={`h-16 rounded-lg border border-border ${colour.token}`} />
              <span className="text-body-sm font-medium">{colour.name}</span>
              <span className="font-mono text-label text-muted-foreground">{colour.value}</span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="typography" className="flex flex-col gap-4">
        <h2 id="typography" className="text-title">
          Typography
        </h2>
        <div className="flex flex-col gap-3 rounded-lg border border-border bg-card p-6">
          <p className="font-heading text-display">Commercial Lease Agreement</p>
          <p className="font-heading text-headline">Matter Overview</p>
          <p className="font-heading text-title">Document Requests</p>
          <p className="text-body">
            Inter body text — Drafting, negotiation and execution of a 10-year commercial lease.
          </p>
          <p className="text-body-sm text-muted-foreground">Inter small — Submitted 16 Dec 2026</p>
          <p className="text-label font-medium uppercase tracking-wider text-muted-foreground">
            Inter label — Client contact
          </p>
          <p className="font-mono text-body-sm">MAT-2026-014 · v3 · 16 Dec 2026, 09:20</p>
        </div>
      </section>

      <section aria-labelledby="buttons" className="flex flex-col gap-4">
        <h2 id="buttons" className="text-title">
          Buttons
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button>
            <FileText aria-hidden="true" />
            Add Document
          </Button>
          <Button variant="outline">Edit Matter</Button>
          <Button variant="ghost">Cancel</Button>
          <Button variant="link">View all activity</Button>
          <Button variant="destructive">Revoke link</Button>
          <Button disabled>Sign document</Button>
          <Button variant="outline" size="icon" aria-label="Upload document">
            <Upload aria-hidden="true" />
          </Button>
        </div>
      </section>

      <section aria-labelledby="statuses" className="flex flex-col gap-6">
        <h2 id="statuses" className="text-title">
          Status badges
        </h2>
        <StatusRow title="Signature progress">
          {signatureStatuses.map(({ label, variant, icon: Icon }) => (
            <Badge key={label} variant={variant}>
              {Icon && <Icon aria-hidden="true" />}
              {label}
            </Badge>
          ))}
        </StatusRow>
        <StatusRow title="Document status">
          {documentStatuses.map(({ label, variant }) => (
            <Badge key={label} variant={variant}>
              {label}
            </Badge>
          ))}
        </StatusRow>
        <StatusRow title="Document request status">
          {requestStatuses.map(({ label, variant }) => (
            <Badge key={label} variant={variant}>
              {label}
            </Badge>
          ))}
        </StatusRow>
        <p className="text-body-sm text-muted-foreground">
          Amber always means “needs attention”. It is never used for normal progress.
        </p>
      </section>
    </main>
  );
}

function StatusRow({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="font-sans text-label font-medium uppercase tracking-wider text-muted-foreground">
        {title}
      </h3>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
