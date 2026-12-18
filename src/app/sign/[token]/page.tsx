import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientSign } from "@/components/public/client-sign";
import { PublicShell } from "@/components/public/public-shell";

export const metadata: Metadata = {
  title: "Review and sign",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SignPage() {
  return (
    <Suspense fallback={<PublicShell>{null}</PublicShell>}>
      <ClientSign />
    </Suspense>
  );
}
