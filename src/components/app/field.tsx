"use client";

import { cloneElement, type ReactElement, type ReactNode, useId } from "react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type ControlProps = {
  id?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

/**
 * Label + control + hint/error, wired for screen readers. The control is either an element (it
 * receives the id and ARIA props) or a function that places them, e.g. on a Select trigger.
 */
export function Field({
  label,
  error,
  hint,
  optional,
  className,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  optional?: boolean;
  className?: string;
  children: ReactElement<ControlProps> | ((control: ControlProps) => ReactNode);
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control: ControlProps = {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  };
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-body-sm font-medium text-foreground">
        {label}
        {optional && <span className="font-normal text-muted-foreground"> (optional)</span>}
      </Label>
      {typeof children === "function" ? children(control) : cloneElement(children, control)}
      {error ? (
        <p id={`${id}-error`} className="text-label text-status-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-label text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Applies server-side field errors (from a 422 response) to a React Hook Form instance. */
export function applyFieldErrors(
  fieldErrors: Record<string, string[]> | undefined,
  setError: (name: never, error: { type: string; message: string }) => void,
): boolean {
  if (!fieldErrors) return false;
  let applied = false;
  for (const [name, messages] of Object.entries(fieldErrors)) {
    if (name === "_" || !messages[0]) continue;
    setError(name as never, { type: "server", message: messages[0] });
    applied = true;
  }
  return applied;
}
