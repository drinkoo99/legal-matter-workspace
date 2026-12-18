"use client";

import { useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api-client";
import { fetchVersionUrl } from "@/lib/queries";

/** Downloads a version through a fresh, short-lived signed URL (issued after authorisation). */
export function useDownload(matterId: string) {
  const [pending, setPending] = useState(false);
  const start = async (documentId: string, versionId: string) => {
    setPending(true);
    try {
      const { url, fileName } = await fetchVersionUrl(
        matterId,
        documentId,
        versionId,
        "attachment",
      );
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  };
  return { start, pending };
}
