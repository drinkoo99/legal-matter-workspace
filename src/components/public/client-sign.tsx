"use client";

import { CheckCircle2, Clock, Download, Loader2, Lock, PenLine, XCircle } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { NameField, type PadValue, SignaturePad } from "@/components/signing/signature-pad";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import { formatDate, formatDateTime } from "@/lib/format";
import type { ClientSigningView } from "@/server/services/signatures";
import { LinkMessage, PublicShell } from "./public-shell";

const PdfPages = dynamic(() => import("@/components/pdf/pdf-pages"), { ssr: false });

/** The client's signing page, reached through the secure link in their email. */
export function ClientSign() {
  const { token } = useParams<{ token: string }>();
  const [view, setView] = useState<ClientSigningView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<ClientSigningView>(`/api/public/sign/${token}`).then(
      (result) => active && setView(result),
      (e: unknown) =>
        active &&
        setError(e instanceof ApiClientError && e.status === 404 ? "invalid" : errorMessage(e)),
    );
    return () => {
      active = false;
    };
  }, [token]);

  const wide = view?.state === "open";
  return (
    <PublicShell wide={wide}>
      {error === "invalid" ? (
        <LinkMessage
          icon={<XCircle aria-hidden className="size-5 text-status-danger" />}
          title="This link is not valid"
        >
          Please open the most recent email from Vale &amp; Hart LLP, or ask your lawyer for a new
          link.
        </LinkMessage>
      ) : error ? (
        <LinkMessage
          icon={<XCircle aria-hidden className="size-5 text-status-danger" />}
          title="Something went wrong"
        >
          {error}
        </LinkMessage>
      ) : !view ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-6" aria-busy="true">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : view.state === "signed" ? (
        <Signed view={view} token={token} />
      ) : view.state === "expired" ? (
        <LinkMessage
          icon={<Clock aria-hidden className="size-5 text-status-warning" />}
          title="This signing link has expired"
        >
          For your security, signing links expire. Please contact Vale &amp; Hart LLP for a new
          link.
        </LinkMessage>
      ) : view.state === "revoked" ? (
        <LinkMessage
          icon={<XCircle aria-hidden className="size-5 text-muted-foreground" />}
          title="This link is no longer active"
        >
          The request was withdrawn or a newer link was sent. Please use the most recent email.
        </LinkMessage>
      ) : (
        <Review view={view} token={token} onSigned={setView} />
      )}
    </PublicShell>
  );
}

function Review({
  view,
  token,
  onSigned,
}: {
  view: ClientSigningView;
  token: string;
  onSigned: (view: ClientSigningView) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api<{ url: string }>(`/api/public/sign/${token}/document`).then(
      (r) => active && setUrl(r.url),
      (e: unknown) => active && setUrlError(errorMessage(e)),
    );
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="space-y-5 pb-20 lg:pb-0">
      <div className="space-y-1">
        <p className="font-mono text-label text-muted-foreground">
          Signature request · {view.reference} · v{view.versionNumber}
        </p>
        <h1 className="text-headline">{view.title}</h1>
        <p className="text-body-sm text-muted-foreground">
          Dear {view.signerName}, please review the document and sign it in the highlighted field on
          page {view.field.page}.
        </p>
      </div>
      {view.message && (
        <p className="rounded-lg border border-border bg-card px-4 py-3 text-body-sm">
          “{view.message}”
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0 rounded-lg border border-border bg-muted p-3 sm:p-5">
          {url ? (
            <PdfPages
              url={url}
              title={view.title}
              maxWidth={760}
              renderOverlay={(page) =>
                page === view.field.page ? (
                  <div
                    className="pointer-events-none absolute flex items-center justify-center rounded-sm border-2 border-status-warning bg-status-warning-soft/80 text-label font-medium text-status-warning"
                    style={{
                      left: `${view.field.x * 100}%`,
                      top: `${view.field.y * 100}%`,
                      width: `${view.field.width * 100}%`,
                      height: `${view.field.height * 100}%`,
                    }}
                  >
                    Sign here
                  </div>
                ) : null
              }
            />
          ) : urlError ? (
            <p role="alert" className="py-10 text-center text-body-sm text-status-danger">
              {urlError}
            </p>
          ) : (
            <p className="flex items-center justify-center gap-2 py-16 text-body-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Loading the document…
            </p>
          )}
        </div>
        <SignPanel view={view} token={token} onSigned={onSigned} />
      </div>
      <div className="fixed inset-x-0 bottom-0 border-t border-border bg-card p-3 lg:hidden">
        <Button asChild size="lg" className="w-full">
          <a href="#sign">
            <PenLine /> Sign document
          </a>
        </Button>
      </div>
    </div>
  );
}

function SignPanel({
  view,
  token,
  onSigned,
}: {
  view: ClientSigningView;
  token: string;
  onSigned: (view: ClientSigningView) => void;
}) {
  const [started, setStarted] = useState(view.status === "STARTED");
  const [fullName, setFullName] = useState(view.signerName);
  const [pad, setPad] = useState<PadValue>({ method: "TYPED", image: null });
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onPad = useCallback((value: PadValue) => setPad(value), []);

  const start = async () => {
    setPending(true);
    setError(null);
    try {
      await api(`/api/public/sign/${token}/start`, { method: "POST" });
      setStarted(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };

  const sign = async () => {
    if (!pad.image || !consent || pending) return;
    setPending(true);
    setError(null);
    try {
      onSigned(
        await api<ClientSigningView>(`/api/public/sign/${token}/sign`, {
          method: "POST",
          body: { fullName: fullName.trim(), method: pad.method, image: pad.image, consent },
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
      setPending(false);
    }
  };

  const ready = Boolean(pad.image && consent && fullName.trim().length >= 2);
  return (
    <aside
      id="sign"
      className="scroll-mt-20 space-y-4 self-start rounded-lg border border-border bg-card p-5 lg:sticky lg:top-6"
    >
      <h2 className="text-title">Your signature</h2>
      {error && (
        <p
          role="alert"
          className="rounded-md bg-status-danger-soft px-3 py-2 text-body-sm text-status-danger"
        >
          {error}
        </p>
      )}
      {!started ? (
        <>
          <p className="text-body-sm text-muted-foreground">
            When you have read the document, continue to sign it electronically.
          </p>
          <Button className="w-full" size="lg" disabled={pending} onClick={() => void start()}>
            {pending ? <Loader2 aria-hidden className="animate-spin" /> : <PenLine />} Continue to
            sign
          </Button>
        </>
      ) : (
        <form
          aria-label="Sign the document"
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void sign();
          }}
        >
          <NameField value={fullName} onChange={setFullName} disabled={pending} />
          <SignaturePad name={fullName} onChange={onPad} disabled={pending} />
          <label className="flex items-start gap-2.5 text-body-sm">
            <Checkbox
              className="mt-0.5"
              checked={consent}
              disabled={pending}
              onCheckedChange={(v) => setConsent(v === true)}
            />
            <span>{view.consentText}</span>
          </label>
          <Button type="submit" className="w-full" size="lg" disabled={!ready || pending}>
            {pending ? <Loader2 aria-hidden className="animate-spin" /> : <PenLine />} Sign document
          </Button>
        </form>
      )}
      <p className="flex items-center gap-1.5 text-label text-muted-foreground">
        <Lock aria-hidden className="size-3.5" /> Secure link
        {view.expiresAt ? `, valid until ${formatDate(view.expiresAt)}` : ""}.
      </p>
    </aside>
  );
}

function Signed({ view, token }: { view: ClientSigningView; token: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const download = async () => {
    setPending(true);
    setError(null);
    try {
      const { url, fileName } = await api<{ url: string; fileName: string }>(
        `/api/public/sign/${token}/document?download=1`,
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  };
  return (
    <LinkMessage
      icon={<CheckCircle2 aria-hidden className="size-5 text-status-success" />}
      title="Document signed"
    >
      <p>
        Thank you. <strong className="text-foreground">{view.title}</strong> was signed
        {view.signedAt ? ` on ${formatDateTime(view.signedAt)}` : ""}. A copy has been emailed to
        you.
      </p>
      <Button className="mt-5" variant="outline" disabled={pending} onClick={() => void download()}>
        <Download /> Download signed copy
      </Button>
      {error && <p className="mt-2 text-status-danger">{error}</p>}
    </LinkMessage>
  );
}
