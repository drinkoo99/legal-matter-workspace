import type { Metadata } from "next";
import { MatterWorkspace } from "@/components/views/matter-workspace";

export const metadata: Metadata = { title: "Matter" };

export default function MatterPage() {
  return <MatterWorkspace />;
}
