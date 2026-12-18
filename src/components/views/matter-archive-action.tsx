"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { api, errorMessage } from "@/lib/api-client";
import type { MatterDetail } from "@/lib/queries";

/** Confirmed archive / restore of a matter. Archiving makes the matter read-only; nothing is deleted. */
export function MatterArchiveAction({
  matterId,
  title,
  archived,
  open,
  onOpenChange,
}: {
  matterId: string;
  title: string;
  archived: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: () =>
      api<MatterDetail>(`/api/matters/${matterId}/${archived ? "restore" : "archive"}`, {
        method: "POST",
      }),
    onSuccess: async (matter) => {
      queryClient.setQueryData(["matters", matterId], matter);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["matters"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
      ]);
      onOpenChange(false);
      toast.success(archived ? "Matter restored" : "Matter archived");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={archived ? "Restore this matter?" : "Archive this matter?"}
      description={
        archived ? (
          <>“{title}” returns to the active matters list and can be edited again.</>
        ) : (
          <>
            “{title}” leaves the active matters list and becomes read-only. Its tasks, notes and
            history are kept, and you can restore it at any time.
          </>
        )
      }
      confirmLabel={archived ? "Restore matter" : "Archive matter"}
      destructive={!archived}
      pending={mutation.isPending}
      onConfirm={() => mutation.mutate()}
    />
  );
}
