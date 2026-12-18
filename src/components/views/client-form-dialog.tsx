"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { applyFieldErrors, Field } from "@/components/app/field";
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
import { Textarea } from "@/components/ui/textarea";
import { api, ApiClientError, errorMessage } from "@/lib/api-client";
import type { ClientDetail } from "@/lib/queries";
import { type ClientInput, clientSchema } from "@/lib/validation";

const valuesOf = (client?: ClientDetail): ClientInput => ({
  name: client?.name ?? "",
  contactName: client?.contactName ?? "",
  contactTitle: client?.contactTitle ?? "",
  email: client?.email ?? "",
  phone: client?.phone ?? "",
  address: client?.address ?? "",
});

/** The form mounts each time the dialog opens, so it always starts from fresh values. */
export function ClientFormDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client?: ClientDetail;
}) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <ClientFormContent {...props} />}
    </Dialog>
  );
}

function ClientFormContent({
  onOpenChange,
  client,
}: {
  onOpenChange: (open: boolean) => void;
  client?: ClientDetail;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ClientInput>({
    resolver: zodResolver(clientSchema),
    defaultValues: valuesOf(client),
  });

  const save = useMutation({
    mutationFn: (values: ClientInput) =>
      client
        ? api<ClientDetail>(`/api/clients/${client.id}`, { method: "PATCH", body: values })
        : api<ClientDetail>("/api/clients", { method: "POST", body: values }),
    onSuccess: async (saved) => {
      queryClient.setQueryData(["clients", saved.id], saved);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["clients"] }),
        queryClient.invalidateQueries({ queryKey: ["matters"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
      ]);
      onOpenChange(false);
      toast.success(client ? "Client updated" : `${saved.name} added`);
      if (!client) router.push(`/clients/${saved.id}`);
    },
    onError: (error) => {
      if (error instanceof ApiClientError && applyFieldErrors(error.fieldErrors, setError)) {
        setFormError("Please correct the highlighted fields.");
      } else {
        setFormError(errorMessage(error));
      }
    },
  });

  return (
    <DialogContent
      className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 sm:max-w-xl"
      onInteractOutside={(event) => save.isPending && event.preventDefault()}
      onEscapeKeyDown={(event) => save.isPending && event.preventDefault()}
    >
      <DialogHeader>
        <DialogTitle className="font-heading text-title">
          {client ? "Edit client" : "New client"}
        </DialogTitle>
        <DialogDescription>
          The client contact receives signing and upload links in later releases.
        </DialogDescription>
      </DialogHeader>
      <form
        id="client-form"
        noValidate
        onSubmit={handleSubmit((values) => {
          setFormError(null);
          save.mutate(values);
        })}
        className="grid gap-4 sm:grid-cols-2"
      >
        {formError && (
          <p
            role="alert"
            className="rounded-md bg-status-danger-soft px-3 py-2 text-body-sm text-status-danger sm:col-span-2"
          >
            {formError}
          </p>
        )}
        <Field label="Client name" error={errors.name?.message} className="sm:col-span-2">
          <Input placeholder="e.g. Northstar Properties Ltd." {...register("name")} />
        </Field>
        <Field label="Contact name" error={errors.contactName?.message}>
          <Input autoComplete="off" {...register("contactName")} />
        </Field>
        <Field label="Contact title" optional error={errors.contactTitle?.message}>
          <Input placeholder="e.g. General Counsel" {...register("contactTitle")} />
        </Field>
        <Field label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="off" {...register("email")} />
        </Field>
        <Field label="Phone" optional error={errors.phone?.message}>
          <Input type="tel" autoComplete="off" {...register("phone")} />
        </Field>
        <Field label="Address" optional error={errors.address?.message} className="sm:col-span-2">
          <Textarea rows={2} {...register("address")} />
        </Field>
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
        <Button type="submit" form="client-form" disabled={save.isPending}>
          {save.isPending && <Loader2 aria-hidden className="animate-spin" />}
          {client ? "Save changes" : "Add client"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
