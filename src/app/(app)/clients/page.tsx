import type { Metadata } from "next";
import { Suspense } from "react";
import { RowsSkeleton } from "@/components/app/states";
import { ClientsView } from "@/components/views/clients-view";

export const metadata: Metadata = { title: "Clients" };

export default function ClientsPage() {
  return (
    <Suspense fallback={<RowsSkeleton rows={8} />}>
      <ClientsView />
    </Suspense>
  );
}
