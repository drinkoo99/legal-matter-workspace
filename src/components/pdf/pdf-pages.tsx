"use client";

import { Loader2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

/**
 * Renders every page of a PDF at the container width, each in a positioned box the exact size of
 * the rendered page (= the page's crop box). Overlays use percentages of that box, which is the
 * same top-left fractional system the server stamps with.
 */
export default function PdfPages({
  url,
  title,
  maxWidth = 900,
  renderOverlay,
  onPageClick,
  onLoaded,
}: {
  url: string;
  title: string;
  maxWidth?: number;
  renderOverlay?: (page: number) => ReactNode;
  /** Called with the click position as fractions of the page (top-left origin). */
  onPageClick?: (page: number, x: number, y: number) => void;
  onLoaded?: (pages: number) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [pages, setPages] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.min(Math.floor(entry.contentRect.width), maxWidth)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [maxWidth]);

  return (
    <div ref={container} className="w-full">
      {failed ? (
        <p role="alert" className="py-10 text-center text-body-sm text-status-danger">
          The PDF could not be displayed.
        </p>
      ) : (
        <Document
          file={url}
          onLoadSuccess={({ numPages }) => {
            setPages(numPages);
            onLoaded?.(numPages);
          }}
          onLoadError={() => setFailed(true)}
          loading={
            <p className="flex items-center justify-center gap-2 py-10 text-body-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" /> Loading PDF…
            </p>
          }
          className="space-y-4"
        >
          {width > 0 &&
            Array.from({ length: pages }, (_, i) => {
              const page = i + 1;
              return (
                <div key={page} className="mx-auto w-fit">
                  <p className="mb-1 font-mono text-label text-muted-foreground">
                    Page {page} of {pages}
                  </p>
                  <div
                    data-page={page}
                    className="relative border border-border bg-card shadow-xs"
                    onClick={(event) => {
                      if (!onPageClick) return;
                      const box = event.currentTarget.getBoundingClientRect();
                      onPageClick(
                        page,
                        (event.clientX - box.left) / box.width,
                        (event.clientY - box.top) / box.height,
                      );
                    }}
                  >
                    <Page
                      pageNumber={page}
                      width={width}
                      renderTextLayer={false}
                      renderAnnotationLayer={false}
                      aria-label={`${title}, page ${page} of ${pages}`}
                    />
                    {renderOverlay?.(page)}
                  </div>
                </div>
              );
            })}
        </Document>
      )}
    </div>
  );
}
