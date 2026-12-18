"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { RequestItem } from "@/lib/queries";

export const REQUEST_STATUS: Record<
  RequestItem["status"],
  { label: string; variant: "neutral" | "info" | "warning" | "success-outline" }
> = {
  REQUESTED: { label: "Requested", variant: "neutral" },
  SUBMITTED: { label: "Submitted", variant: "info" },
  NEEDS_REVIEW: { label: "Needs review", variant: "warning" },
  CHANGES_REQUESTED: { label: "Changes requested", variant: "warning" },
  ACCEPTED: { label: "Accepted", variant: "success-outline" },
  CANCELLED: { label: "Cancelled", variant: "neutral" },
};

export function useRequestAction(matterId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, body }: { id: string; action: string; body?: unknown }) =>
      api<RequestItem>(`/api/matters/${matterId}/requests/${id}/${action}`, {
        method: "POST",
        body: body ?? {},
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["matters", matterId] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["emails"] }),
      ]);
    },
  });
}
