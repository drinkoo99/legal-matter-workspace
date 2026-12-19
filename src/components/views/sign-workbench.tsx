"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MousePointerClick, PenLine, Send } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { type KeyboardEvent, type PointerEvent, useCallback, useState } from "react";
import { toast } from "sonner";
import { useAdmin } from "@/components/app/admin-context";
import { useBreadcrumbs } from "@/components/app/breadcrumbs";
import { ErrorState } from "@/components/app/states";
import { NameField, type PadValue, SignaturePad } from "@/components/signing/signature-pad";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api-client";
import { clampField, CONSENT_TEXT, DEFAULT_FIELD, type SignatureField } from "@/lib/signing";
import { fetchVersionUrl, type SignatureItem, useDocument, useMatter } from "@/lib/queries";

const PdfPages = dynamic(() => import("@/components/pdf/pdf-pages"), { ssr: false });

/**
 * Signing workbench: the admin places one signature field on a page of a specific PDF version,
 * then either sends it to the client for signature (mode=request) or signs it themselves
 * (mode=self). The field is stored as fractions of the page, exactly as it is drawn here.
 */
export function SignWorkbench() {
  const { id: matterId } = useParams<{ id: string }>();
  const search = useSearchParams();
  const documentId = search.get("document") ?? "";
  const versionId = search.get("version") ?? "";
  const mode = search.get("mode") === "self" ? "self" : "request";
  const router = useRouter();
  const queryClient = useQueryClient();
  const admin = useAdmin();
  const matter = useMatter(matterId);
  const document = useDocument(matterId, documentId);
  const version = document.data?.versions.find((v) => v.id === versionId);
  const [field, setField] = useState<SignatureField | null>(null);
  const [message, setMessage] = useState("");
  const [fullName, setFullName] = useState(admin.name);
  const [pad, setPad] = useState<PadValue>({ method: "TYPED", image: null });
  const [consent, setConsent] = useState(false);
  const onPad = useCallback((value: PadValue) => setPad(value), []);

  useBreadcrumbs([
    { label: "Matters", href: "/matters" },
    { label: matter.data?.reference ?? "…", href: `/matters/${matterId}`, mono: true },
    { label: mode === "self" ? "Sign document" : "Request signature" },
  ]);

  const link = useQuery({
    queryKey: ["version-url", versionId],
    queryFn: () => fetchVersionUrl(matterId, documentId, versionId, "inline"),
    enabled: Boolean(version),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });

  const done = async (message: string) => {
    await queryClient.invalidateQueries({ queryKey: ["matters", matterId] });
    await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    toast.success(message);
    router.push(`/matters/${matterId}`);
  };

  const send = useMutation({
    mutationFn: () =>
      api<SignatureItem>(`/api/matters/${matterId}/signatures`, {
        method: "POST",
        body: { documentId, versionId, field, message: message.trim() || undefined },
      }),
    onSuccess: (r) => done(`Sent to ${r.signerName} for signature`),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const signSelf = useMutation({
    mutationFn: () =>
      api<SignatureItem>(`/api/matters/${matterId}/signatures/admin-sign`, {
        method: "POST",
        body: {
          documentId,
          versionId,
          field,
          signature: { fullName: fullName.trim(), method: pad.method, image: pad.image, consent },
        },
      }),
    onSuccess: () => done("Document signed — the signed copy was added as a new version"),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const busy = send.isPending || signSelf.isPending;

  const place = (page: number, x: number, y: number) =>
    setField(
      clampField({
        page,
        x: x - DEFAULT_FIELD.width / 2,
        y: y - DEFAULT_FIELD.height / 2,
        ...DEFAULT_FIELD,
      }),
    );

  if (document.isError || (document.data && !version)) {
    return (
      <ErrorState
        message={document.isError ? errorMessage(document.error) : "This version does not exist."}
      />
    );
  }
  if (version?.kind === "SIGNED") {
    return <ErrorState message="A signed copy cannot be signed again." />;
  }

  const signerName = matter.data?.client.contactName ?? "the client";
  const canSign = Boolean(field && pad.image && consent && fullName.trim().length >= 2);

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-2 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-label text-muted-foreground">
            {matter.data?.reference} ·{" "}
            {version ? `v${version.versionNumber} · ${version.pageCount} pages` : "…"}
          </p>
          <h1 className="text-headline">
            {mode === "self" ? "Sign document" : "Request signature"}
          </h1>
          <p className="text-body-sm text-muted-foreground">{document.data?.title ?? "Loading…"}</p>
        </div>
        <Button asChild variant="outline">
          <Link href={`/matters/${matterId}`}>Back to matter</Link>
        </Button>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 rounded-lg border border-border bg-muted p-3 sm:p-5">
          <p className="mb-3 flex items-center gap-2 text-body-sm text-muted-foreground">
            <MousePointerClick aria-hidden className="size-4" />
            {field
              ? "Drag the field to move it, or its corner to resize. Arrow keys nudge it; + and − resize it. Click another page to move it there."
              : "Click where the signature should go."}
          </p>
          {link.data ? (
            <PdfPages
              url={link.data.url}
              title={document.data?.title ?? "Document"}
              maxWidth={760}
              onPageClick={busy ? undefined : place}
              renderOverlay={(page) =>
                field?.page === page ? (
                  <FieldBox
                    field={field}
                    label={mode === "self" ? fullName || admin.name : signerName}
                    onChange={setField}
                  />
                ) : null
              }
            />
          ) : link.isError ? (
            <ErrorState message={errorMessage(link.error)} onRetry={() => void link.refetch()} />
          ) : (
            <p className="flex items-center justify-center gap-2 py-16 text-body-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Loading the document…
            </p>
          )}
        </div>

        <aside className="space-y-5 self-start rounded-lg border border-border bg-card p-5 lg:sticky lg:top-20">
          <div>
            <h2 className="text-title">Signature field</h2>
            <p className="mt-1 text-body-sm text-muted-foreground">
              {field ? `Page ${field.page}, placed.` : "Not placed yet — click on the document."}
            </p>
          </div>

          {mode === "request" ? (
            <>
              <div className="rounded-md border border-border px-3 py-2.5">
                <p className="text-label font-medium tracking-wide text-muted-foreground uppercase">
                  Signer
                </p>
                <p className="font-medium">{signerName}</p>
                <p className="text-body-sm text-muted-foreground">{matter.data?.client.email}</p>
                <p className="mt-1 text-label text-muted-foreground">One signer per PDF version.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="signing-message" className="text-body-sm font-medium">
                  Message <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Textarea
                  id="signing-message"
                  rows={3}
                  maxLength={1000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Shown in the email and on the signing page"
                />
              </div>
              <Button className="w-full" disabled={!field || busy} onClick={() => send.mutate()}>
                {send.isPending ? <Loader2 aria-hidden className="animate-spin" /> : <Send />}
                Send for signature
              </Button>
              <p className="text-label text-muted-foreground">
                The client receives a secure link by email, valid for 14 days. No account needed.
              </p>
            </>
          ) : (
            <>
              <NameField value={fullName} onChange={setFullName} disabled={busy} />
              <SignaturePad name={fullName} onChange={onPad} disabled={busy} />
              <label className="flex items-start gap-2.5 text-body-sm">
                <Checkbox
                  className="mt-0.5"
                  checked={consent}
                  disabled={busy}
                  onCheckedChange={(v) => setConsent(v === true)}
                />
                <span>{CONSENT_TEXT}</span>
              </label>
              <Button
                className="w-full"
                disabled={!canSign || busy}
                onClick={() => signSelf.mutate()}
              >
                {signSelf.isPending ? (
                  <Loader2 aria-hidden className="animate-spin" />
                ) : (
                  <PenLine />
                )}
                Sign document
              </Button>
              <p className="text-label text-muted-foreground">
                The signed PDF becomes a new version; the original is kept unchanged.
              </p>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}

/** The draggable, resizable signature field drawn over its page. */
function FieldBox({
  field,
  label,
  onChange,
}: {
  field: SignatureField;
  label: string;
  onChange: (field: SignatureField) => void;
}) {
  const drag = (event: PointerEvent<HTMLElement>, resize: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    const page = (
      event.currentTarget.closest("[data-page]") as HTMLElement
    ).getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const origin = field;
    const move = (e: globalThis.PointerEvent) => {
      const dx = (e.clientX - startX) / page.width;
      const dy = (e.clientY - startY) / page.height;
      onChange(
        clampField(
          resize
            ? { ...origin, width: origin.width + dx, height: origin.height + dy }
            : { ...origin, x: origin.x + dx, y: origin.y + dy },
        ),
      );
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Arrow keys move the field; + and − resize it (keeping its proportions). Shift makes the
  // step larger.
  const nudge = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const scale = { "+": 1.1, "=": 1.1, "-": 1 / 1.1, _: 1 / 1.1 }[event.key];
    if (scale) {
      event.preventDefault();
      onChange(clampField({ ...field, width: field.width * scale, height: field.height * scale }));
      return;
    }
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const d = delta[event.key];
    if (!d) return;
    event.preventDefault();
    onChange(clampField({ ...field, x: field.x + d[0], y: field.y + d[1] }));
  };

  return (
    <div
      role="group"
      tabIndex={0}
      aria-label={`Signature field on page ${field.page}. Arrow keys move it; plus and minus resize it.`}
      onKeyDown={nudge}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => drag(e, false)}
      className="absolute flex cursor-move touch-none items-center justify-center rounded-sm border-2 border-dashed border-primary bg-accent/70 text-label font-medium text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      style={{
        left: `${field.x * 100}%`,
        top: `${field.y * 100}%`,
        width: `${field.width * 100}%`,
        height: `${field.height * 100}%`,
      }}
    >
      <span className="truncate px-2">Signature — {label}</span>
      <span
        aria-hidden
        onPointerDown={(e) => drag(e, true)}
        className="absolute -right-1.5 -bottom-1.5 size-3 cursor-nwse-resize rounded-sm border border-primary bg-card"
      />
    </div>
  );
}
