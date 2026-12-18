import type { Metadata } from "next";
import { ClientDetailView } from "@/components/views/client-detail-view";

export const metadata: Metadata = { title: "Client" };

export default function ClientPage() {
  return <ClientDetailView />;
}
