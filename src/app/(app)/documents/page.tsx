import type { Metadata } from "next";
import { Suspense } from "react";
import { RowsSkeleton } from "@/components/app/states";
import { DocumentIndexView } from "@/components/views/document-index-view";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage() {
  return (
    <Suspense fallback={<RowsSkeleton rows={8} />}>
      <DocumentIndexView />
    </Suspense>
  );
}
