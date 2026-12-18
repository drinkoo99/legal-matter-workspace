"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileQuestion, Loader2, Plus } from "lucide-react";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { applyFieldErrors, Field } from "@/components/app/field";
import { SectionHeading } from "@/components/app/page-header";
import { ErrorState, RowsSkeleton } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import { DOCUMENT_CATEGORIES, DOCUMENT_CATEGORY_LABEL } from "@/lib/domain";
import { formatDate, formatDay } from "@/lib/format";
import { type MatterDetail, type RequestItem, useRequests } from "@/lib/queries";
import { type DocumentRequestInput, documentRequestSchema } from "@/lib/validation";
import { REQUEST_STATUS, useRequestAction } from "./request-shared";
import { ReviewSubmissionDialog } from "./review-submission-dialog";

const OPEN: RequestItem["status"][] = ["REQUESTED", "CHANGES_REQUESTED"];

/** Document requests to the client: create, follow up, review submissions. */
export function RequestsPanel({ matter }: { matter: MatterDetail }) {
  const archived = Boolean(matter.archivedAt);
  const { data, isLoading, isError, error, refetch } = useRequests(matter.id);
  const action = useRequestAction(matter.id);
  const [creating, setCreating] = useState(false);
  const [reviewing, setReviewing] = useState<RequestItem | null>(null);
  const [cancelling, setCancelling] = useState<RequestItem | null>(null);
  const items = data?.items ?? [];
  const outstanding = items.filter((r) => !["ACCEPTED", "CANCELLED"].includes(r.status)).length;

  const run = (id: string, name: string, done: string) =>
    action.mutate(
      { id, action: name },
      { onSuccess: () => toast.success(done), onError: (e) => toast.error(errorMessage(e)) },
    );

  return (
    <section aria-labelledby="requests-heading">
      <SectionHeading
        id="requests-heading"
        title="Document requests"
        meta={data ? `${outstanding} outstanding` : undefined}
        action={
          !archived ? (
            <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
              <Plus /> Request document
            </Button>
          ) : undefined
        }
      />
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {isError ? (
          <ErrorState
            className="border-0"
            message={errorMessage(error)}
            onRetry={() => void refetch()}
          />
        ) : isLoading ? (
          <RowsSkeleton rows={2} />
        ) : items.length === 0 ? (
          <div className="flex items-start gap-3 px-4 py-5">
            <FileQuestion aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
            <p className="text-body-sm text-muted-foreground">
              No documents requested yet. Ask {matter.client.contactName} for a document and they
              receive a secure upload link by email — no account needed.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {items.map((r) => {
              const status = REQUEST_STATUS[r.status];
              const linkExpired = r.link?.state === "expired";
              return (
                <li
                  key={r.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{r.title}</span>
                      <Badge variant={status.variant}>{status.label}</Badge>
                      {linkExpired && OPEN.includes(r.status) && (
                        <Badge variant="warning">Link expired</Badge>
                      )}
                    </p>
                    {r.status === "CHANGES_REQUESTED" && r.reviewNote && (
                      <p className="text-body-sm text-foreground">“{r.reviewNote}”</p>
                    )}
                    <p className="text-body-sm text-muted-foreground">
                      {r.status === "NEEDS_REVIEW" && r.submittedAt
                        ? `Submitted ${formatDate(r.submittedAt)} · v${r.submissions[0]?.versionNumber ?? 1}`
                        : r.status === "SUBMITTED"
                          ? "The upload is being checked…"
                          : r.status === "ACCEPTED" && r.acceptedAt
                            ? `Accepted ${formatDate(r.acceptedAt)}`
                            : r.status === "CANCELLED" && r.cancelledAt
                              ? `Cancelled ${formatDate(r.cancelledAt)}`
                              : [
                                  r.dueOn && `Due ${formatDay(r.dueOn)}`,
                                  r.link && `Link expires ${formatDate(r.link.expiresAt)}`,
                                ]
                                  .filter(Boolean)
                                  .join(" · ") || "Waiting for the client"}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1">
                    {(r.status === "NEEDS_REVIEW" || r.status === "ACCEPTED") && (
                      <Button variant="outline" size="sm" onClick={() => setReviewing(r)}>
                        {r.status === "NEEDS_REVIEW" ? "Review" : "View"}
                      </Button>
                    )}
                    {OPEN.includes(r.status) && !archived && (
                      <>
                        {!linkExpired && (
                          <Button
                            variant="link"
                            size="sm"
                            disabled={action.isPending}
                            onClick={() => run(r.id, "remind", "Reminder sent")}
                          >
                            Send reminder
                          </Button>
                        )}
                        <Button
                          variant="link"
                          size="sm"
                          disabled={action.isPending}
                          onClick={() => run(r.id, "reissue", "A new link was sent")}
                        >
                          {linkExpired ? "Send new link" : "Resend link"}
                        </Button>
                        <Button
                          variant="link"
                          size="sm"
                          className="text-status-danger"
                          onClick={() => setCancelling(r)}
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <CreateRequestDialog matter={matter} open={creating} onOpenChange={setCreating} />
      <ReviewSubmissionDialog
        matterId={matter.id}
        request={reviewing}
        onClose={() => setReviewing(null)}
      />
      <ConfirmDialog
        open={cancelling !== null}
        onOpenChange={(open) => !open && setCancelling(null)}
        title="Cancel this request?"
        description={`“${cancelling?.title}” will be closed and its upload link will stop working. This cannot be undone.`}
        confirmLabel="Cancel request"
        pending={action.isPending}
        onConfirm={() =>
          cancelling &&
          action.mutate(
            { id: cancelling.id, action: "cancel" },
            {
              onSuccess: () => {
                toast.success("Request cancelled");
                setCancelling(null);
              },
              onError: (e) => toast.error(errorMessage(e)),
            },
          )
        }
      />
    </section>
  );
}

function CreateRequestDialog({
  matter,
  open,
  onOpenChange,
}: {
  matter: MatterDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <CreateRequestContent matter={matter} onOpenChange={onOpenChange} />}
    </Dialog>
  );
}

function CreateRequestContent({
  matter,
  onOpenChange,
}: {
  matter: MatterDetail;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<DocumentRequestInput>({
    resolver: zodResolver(documentRequestSchema),
    defaultValues: { title: "", instructions: "", dueOn: "", category: "CORPORATE" },
  });
  const save = useMutation({
    mutationFn: (values: DocumentRequestInput) =>
      api<RequestItem>(`/api/matters/${matter.id}/requests`, { method: "POST", body: values }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["matters", matter.id] }),
        queryClient.invalidateQueries({ queryKey: ["emails"] }),
      ]);
      toast.success(`Request sent to ${matter.client.contactName}`);
      onOpenChange(false);
    },
    onError: (error) => {
      if (error instanceof ApiClientError && applyFieldErrors(error.fieldErrors, setError)) {
        setFormError("Please correct the highlighted fields.");
      } else setFormError(errorMessage(error));
    },
  });

  return (
    <DialogContent
      className="p-6 sm:max-w-lg"
      onInteractOutside={(e) => save.isPending && e.preventDefault()}
      onEscapeKeyDown={(e) => save.isPending && e.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle className="font-heading text-title">Request a document</DialogTitle>
        <DialogDescription>
          {matter.client.contactName} ({matter.client.email}) receives a secure upload link, valid
          for 14 days.
        </DialogDescription>
      </DialogHeader>
      <form
        id="request-form"
        noValidate
        onSubmit={handleSubmit((v) => save.mutate(v))}
        className="space-y-4"
      >
        {formError && (
          <p
            role="alert"
            className="rounded-md bg-status-danger-soft px-3 py-2 text-body-sm text-status-danger"
          >
            {formError}
          </p>
        )}
        <Field label="Document" error={errors.title?.message}>
          <Input placeholder="e.g. Certificate of building insurance" {...register("title")} />
        </Field>
        <Field label="Instructions" optional error={errors.instructions?.message}>
          <Textarea
            rows={3}
            placeholder="What exactly is needed, and any requirements"
            {...register("instructions")}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Due date" optional error={errors.dueOn?.message}>
            <Input type="date" {...register("dueOn")} />
          </Field>
          <Field label="Category" error={errors.category?.message}>
            {(a11y) => (
              <Controller
                control={control}
                name="category"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger {...a11y} className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DOCUMENT_CATEGORIES.map((c) => (
                        <SelectItem key={c} value={c}>
                          {DOCUMENT_CATEGORY_LABEL[c]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            )}
          </Field>
        </div>
      </form>
      <DialogFooter className="gap-2">
        <Button variant="outline" disabled={save.isPending} onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="submit" form="request-form" disabled={save.isPending}>
          {save.isPending && <Loader2 aria-hidden className="animate-spin" />}
          Send request
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
