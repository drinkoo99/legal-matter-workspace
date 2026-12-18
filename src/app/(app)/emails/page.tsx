import type { Metadata } from "next";
import { EmailLogView } from "@/components/views/email-log-view";

export const metadata: Metadata = { title: "Email log" };

export default function EmailsPage() {
  return <EmailLogView />;
}
