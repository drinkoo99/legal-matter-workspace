"use client";

import { createContext, type ReactNode, useContext } from "react";

export type ShellAdmin = { name: string; email: string };

const AdminContext = createContext<ShellAdmin | null>(null);

export function AdminProvider({ admin, children }: { admin: ShellAdmin; children: ReactNode }) {
  return <AdminContext value={admin}>{children}</AdminContext>;
}

/** The signed-in administrator (name and email only). */
export function useAdmin(): ShellAdmin {
  const admin = useContext(AdminContext);
  if (!admin) throw new Error("useAdmin must be used inside the app shell");
  return admin;
}
