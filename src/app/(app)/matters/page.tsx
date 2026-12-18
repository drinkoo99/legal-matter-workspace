import type { Metadata } from "next";
import { Suspense } from "react";
import { RowsSkeleton } from "@/components/app/states";
import { MattersView } from "@/components/views/matters-view";

export const metadata: Metadata = { title: "Matters" };

export default function MattersPage() {
  return (
    <Suspense fallback={<RowsSkeleton rows={8} />}>
      <MattersView />
    </Suspense>
  );
}
