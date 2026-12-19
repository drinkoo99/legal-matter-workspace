import { adminRoute } from "@/server/api-route";
import { demoMode, emailDeliveryMode, listEmailLog, outboxSummary } from "@/server/email/outbox";
import { json, notFound } from "@/server/http";

/** Demo email log: emails as recipients see them, with working links. DEMO_MODE only. */
export const GET = adminRoute(async () => {
  if (!demoMode()) throw notFound("Page");
  const [items, summary] = await Promise.all([listEmailLog(), outboxSummary()]);
  return json({ items, summary, delivery: emailDeliveryMode() });
});
