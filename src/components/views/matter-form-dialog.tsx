"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import { toast } from "sonner";
import { applyFieldErrors, Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { todayIso } from "@/lib/dates";
import {
  MATTER_PRIORITIES,
  MATTER_PRIORITY_LABEL,
  MATTER_STATUSES,
  MATTER_STATUS_LABEL,
  PRACTICE_AREAS,
} from "@/lib/domain";
import { type MatterDetail, useClientOptions } from "@/lib/queries";
import {
  type MatterCreateInput,
  matterCreateSchema,
  type MatterUpdateInput,
} from "@/lib/validation";

const emptyValues = (clientId?: string): MatterCreateInput => ({
  clientId: clientId ?? "",
  title: "",
  description: "",
  practiceArea: "",
  status: "OPEN",
  priority: "MEDIUM",
  openedOn: todayIso(),
  keyDates: [],
});

const valuesOf = (matter: MatterDetail): MatterCreateInput => ({
  clientId: matter.client.id,
  title: matter.title,
  description: matter.description ?? "",
  practiceArea: matter.practiceArea,
  status: matter.status,
  priority: matter.priority,
  openedOn: matter.openedOn,
  keyDates: matter.keyDates.map(({ label, date, isDeadline }) => ({ label, date, isDeadline })),
});

/** Create a matter, or edit one when `matter` is given. The client is fixed after creation. */
/** The form mounts each time the dialog opens, so it always starts from fresh values. */
export function MatterFormDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  matter?: MatterDetail;
  defaultClientId?: string;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <MatterFormContent {...props} />}
    </Dialog>
  );
}

function MatterFormContent({
  onOpenChange,
  matter,
  defaultClientId,
}: {
  onOpenChange: (open: boolean) => void;
  matter?: MatterDetail;
  defaultClientId?: string;
}) {
  const editing = Boolean(matter);
  const router = useRouter();
  const queryClient = useQueryClient();
  const areasId = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const clients = useClientOptions(!editing);

  const form = useForm<MatterCreateInput>({
    resolver: zodResolver(matterCreateSchema),
    defaultValues: matter ? valuesOf(matter) : emptyValues(defaultClientId),
  });
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = form;
  const keyDates = useFieldArray({ control, name: "keyDates" });

  const save = useMutation({
    mutationFn: (values: MatterCreateInput) => {
      if (matter) {
        // The client cannot change after opening; only the editable fields are sent.
        const update: MatterUpdateInput = {
          title: values.title,
          description: values.description,
          practiceArea: values.practiceArea,
          status: values.status,
          priority: values.priority,
          openedOn: values.openedOn,
          keyDates: values.keyDates,
        };
        return api<MatterDetail>(`/api/matters/${matter.id}`, { method: "PATCH", body: update });
      }
      return api<MatterDetail>("/api/matters", { method: "POST", body: values });
    },
    onSuccess: async (saved) => {
      queryClient.setQueryData(["matters", saved.id], saved);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["matters"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
      ]);
      onOpenChange(false);
      if (editing) {
        toast.success("Matter updated");
      } else {
        toast.success(`Matter ${saved.reference} opened`);
        router.push(`/matters/${saved.id}`);
      }
    },
    onError: (error) => {
      if (error instanceof ApiClientError && applyFieldErrors(error.fieldErrors, setError)) {
        setFormError("Please correct the highlighted fields.");
      } else {
        setFormError(errorMessage(error));
      }
    },
  });

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    save.mutate(values);
  });

  return (
    <DialogContent
      className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:max-w-2xl"
      onInteractOutside={(event) => save.isPending && event.preventDefault()}
      onEscapeKeyDown={(event) => save.isPending && event.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle className="font-heading text-title">
          {editing ? "Edit matter" : "New matter"}
        </DialogTitle>
        <DialogDescription>
          {editing
            ? `${matter?.reference} · ${matter?.client.name}`
            : "The reference number is assigned automatically when the matter is opened."}
        </DialogDescription>
      </DialogHeader>

      <form id="matter-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
        {formError && (
          <p
            role="alert"
            className="rounded-md bg-status-danger-soft px-3 py-2 text-body-sm text-status-danger sm:col-span-2"
          >
            {formError}
          </p>
        )}
        {editing ? (
          <div className="space-y-1.5 sm:col-span-2">
            <p className="text-body-sm font-medium">Client</p>
            <p className="text-body-sm text-muted-foreground">
              {matter?.client.name}{" "}
              <span className="text-label">(fixed once a matter is opened)</span>
            </p>
          </div>
        ) : (
          <Field label="Client" error={errors.clientId?.message} className="sm:col-span-2">
            {(a11y) => (
              <Controller
                control={control}
                name="clientId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger {...a11y} className="w-full" onBlur={field.onBlur}>
                      <SelectValue
                        placeholder={clients.isLoading ? "Loading clients…" : "Choose a client"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {clients.data?.items.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                      {clients.data?.items.length === 0 && (
                        <p className="px-2 py-1.5 text-body-sm text-muted-foreground">
                          No active clients. Add a client first.
                        </p>
                      )}
                    </SelectContent>
                  </Select>
                )}
              />
            )}
          </Field>
        )}

        <Field label="Matter title" error={errors.title?.message} className="sm:col-span-2">
          <Input placeholder="e.g. Commercial Lease Agreement" {...register("title")} />
        </Field>

        <Field label="Practice area" error={errors.practiceArea?.message}>
          <Input list={areasId} placeholder="Choose or type" {...register("practiceArea")} />
        </Field>
        <datalist id={areasId}>
          {PRACTICE_AREAS.map((area) => (
            <option key={area} value={area} />
          ))}
        </datalist>

        <Field label="Opened" error={errors.openedOn?.message}>
          <Input type="date" {...register("openedOn")} />
        </Field>

        <Field label="Status" error={errors.status?.message}>
          {(a11y) => (
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MATTER_STATUSES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {MATTER_STATUS_LABEL[s]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          )}
        </Field>

        <Field label="Priority" error={errors.priority?.message}>
          {(a11y) => (
            <Controller
              control={control}
              name="priority"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger {...a11y} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MATTER_PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p}>
                        {MATTER_PRIORITY_LABEL[p]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          )}
        </Field>

        <Field
          label="Overview"
          optional
          error={errors.description?.message}
          className="sm:col-span-2"
        >
          <Textarea
            rows={4}
            placeholder="Scope, key terms and context"
            {...register("description")}
          />
        </Field>

        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-body-sm font-medium">Key dates</legend>
          {keyDates.fields.length === 0 && (
            <p className="text-body-sm text-muted-foreground">
              No key dates yet. Deadlines appear in the matters list and on the dashboard.
            </p>
          )}
          <ul className="space-y-2">
            {keyDates.fields.map((item, index) => {
              const rowErrors = errors.keyDates?.[index];
              return (
                <li
                  key={item.id}
                  className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-md border border-border p-2 sm:grid-cols-[1fr_10rem_auto_auto]"
                >
                  <div>
                    <Input
                      aria-label={`Key date ${index + 1} label`}
                      aria-invalid={rowErrors?.label ? true : undefined}
                      placeholder="e.g. Completion deadline"
                      {...register(`keyDates.${index}.label`)}
                    />
                    {rowErrors?.label && (
                      <p className="mt-1 text-label text-status-danger">
                        {rowErrors.label.message}
                      </p>
                    )}
                  </div>
                  <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
                    <Input
                      type="date"
                      aria-label={`Key date ${index + 1} date`}
                      aria-invalid={rowErrors?.date ? true : undefined}
                      {...register(`keyDates.${index}.date`)}
                    />
                    {rowErrors?.date && (
                      <p className="mt-1 text-label text-status-danger">{rowErrors.date.message}</p>
                    )}
                  </div>
                  <Controller
                    control={control}
                    name={`keyDates.${index}.isDeadline`}
                    render={({ field }) => (
                      <label className="order-4 flex h-9 items-center gap-2 text-body-sm sm:order-none">
                        <Checkbox
                          checked={field.value}
                          onCheckedChange={(v) => field.onChange(v === true)}
                        />
                        Deadline
                      </label>
                    )}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove key date ${index + 1}`}
                    onClick={() => keyDates.remove(index)}
                  >
                    <Trash2 />
                  </Button>
                </li>
              );
            })}
          </ul>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={keyDates.fields.length >= 20}
            onClick={() => keyDates.append({ label: "", date: "", isDeadline: true })}
          >
            <Plus /> Add key date
          </Button>
        </fieldset>
      </form>

      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={save.isPending}
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" form="matter-form" disabled={save.isPending}>
          {save.isPending && <Loader2 aria-hidden className="animate-spin" />}
          {editing ? "Save changes" : "Open matter"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
