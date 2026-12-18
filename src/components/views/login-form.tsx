"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, ScrollText } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { Field } from "@/components/app/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, ApiClientError, safeNextPath } from "@/lib/api-client";
import { type LoginInput, loginSchema } from "@/lib/validation";

export function LoginForm() {
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api("/api/auth/login", { method: "POST", body: values });
      const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
      // Full navigation so the server renders the workspace with the new session.
      window.location.assign(next);
    } catch (error) {
      setFormError(
        error instanceof ApiClientError ? error.message : "Sign-in failed. Please try again.",
      );
    }
  });

  return (
    <div className="w-full max-w-sm">
      <div className="mb-8 flex items-center gap-2.5">
        <span className="flex size-9 items-center justify-center rounded-md border border-border bg-card text-primary">
          <ScrollText aria-hidden className="size-5" />
        </span>
        <span className="leading-tight">
          <span className="block font-heading text-title text-foreground">Docket</span>
          <span className="block text-label text-muted-foreground">Vale &amp; Hart LLP</span>
        </span>
      </div>

      <div className="rounded-lg border border-border bg-card p-6 sm:p-8">
        <h1 className="text-headline">Sign in</h1>
        <p className="mt-1 text-body-sm text-muted-foreground">
          Matter workspace for Vale &amp; Hart administrators.
        </p>

        <form onSubmit={onSubmit} noValidate className="mt-6 space-y-4">
          {formError && (
            <p
              role="alert"
              className="rounded-md border border-status-danger/20 bg-status-danger-soft px-3 py-2 text-body-sm text-status-danger"
            >
              {formError}
            </p>
          )}
          <Field label="Email" error={errors.email?.message}>
            <Input
              type="email"
              autoComplete="username"
              autoFocus
              disabled={isSubmitting}
              {...register("email")}
            />
          </Field>
          <Field label="Password" error={errors.password?.message}>
            <PasswordInput
              visible={showPassword}
              onToggle={() => setShowPassword((v) => !v)}
              disabled={isSubmitting}
              {...register("password")}
            />
          </Field>
          <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 aria-hidden className="animate-spin" /> Signing in…
              </>
            ) : (
              "Sign in"
            )}
          </Button>
        </form>
      </div>
      <p className="mt-6 text-center text-label text-muted-foreground">
        Sessions end after 12 hours of inactivity.
      </p>
    </div>
  );
}

function PasswordInput({
  visible,
  onToggle,
  ...props
}: React.ComponentProps<typeof Input> & { visible: boolean; onToggle: () => void }) {
  return (
    <div className="relative">
      <Input
        {...props}
        type={visible ? "text" : "password"}
        autoComplete="current-password"
        className="pr-10"
      />
      <button
        type="button"
        onClick={onToggle}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        className="absolute top-1/2 right-1 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {visible ? (
          <EyeOff aria-hidden className="size-4" />
        ) : (
          <Eye aria-hidden className="size-4" />
        )}
      </button>
    </div>
  );
}
