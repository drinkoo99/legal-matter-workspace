"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";

// The PDF.js worker is bundled with the app (no third-party CDN on document pages).
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

/** Renders every page of a PDF at the width of its container. Client-only (see pdf-preview). */
export default function PdfViewer({ url, title }: { url: string; title: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pages, setPages] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.min(Math.floor(entry.contentRect.width), 900)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={container} className="w-full">
      {failed ? (
        <p role="alert" className="py-10 text-center text-body-sm text-status-danger">
          The PDF could not be displayed. Try downloading it instead.
        </p>
      ) : (
        <Document
          file={url}
          onLoadSuccess={({ numPages }) => setPages(numPages)}
          onLoadError={() => setFailed(true)}
          loading={
            <p className="flex items-center justify-center gap-2 py-10 text-body-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Loading PDF…
            </p>
          }
          className="space-y-4"
        >
          {width > 0 &&
            Array.from({ length: pages }, (_, i) => (
              <div key={i} className="mx-auto w-fit border border-border bg-card shadow-xs">
                <Page
                  pageNumber={i + 1}
                  width={width}
                  renderTextLayer={false}
                  renderAnnotationLayer={false}
                  aria-label={`${title}, page ${i + 1} of ${pages}`}
                />
              </div>
            ))}
        </Document>
      )}
    </div>
  );
}
