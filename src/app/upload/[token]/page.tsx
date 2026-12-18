import type { Metadata } from "next";
import { Suspense } from "react";
import { ClientUpload } from "@/components/public/client-upload";
import { PublicShell } from "@/components/public/public-shell";

export const metadata: Metadata = {
  title: "Upload a document",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function UploadPage() {
  return (
    <Suspense fallback={<PublicShell>{null}</PublicShell>}>
      <ClientUpload />
    </Suspense>
  );
}
