import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/components/views/login-form";
import { getCurrentAdmin } from "@/server/auth/current-admin";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-12">
      <Suspense fallback={null}>
        <RedirectIfSignedIn />
      </Suspense>
      <LoginForm />
    </main>
  );
}

async function RedirectIfSignedIn() {
  if (await getCurrentAdmin()) redirect("/dashboard");
  return null;
}
