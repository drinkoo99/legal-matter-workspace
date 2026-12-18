import { redirect } from "next/navigation";

// The workspace starts at the dashboard; unauthenticated visitors are sent on to sign-in.
export default function HomePage() {
  redirect("/dashboard");
}
