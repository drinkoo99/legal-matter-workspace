import type { Metadata } from "next";
import { Suspense } from "react";
import { RowsSkeleton } from "@/components/app/states";
import { SignWorkbench } from "@/components/views/sign-workbench";

export const metadata: Metadata = { title: "Signature" };

export default function SignPage() {
  return (
    <Suspense fallback={<RowsSkeleton rows={6} />}>
      <SignWorkbench />
    </Suspense>
  );
}
