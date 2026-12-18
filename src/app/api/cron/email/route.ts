import { processOutbox } from "@/server/email/outbox";
import { json, toErrorResponse } from "@/server/http";
import { timingSafeEqual } from "node:crypto";

/**
 * Optional scheduled delivery (e.g. Vercel Cron): GET with `Authorization: Bearer <CRON_SECRET>`.
 * Disabled unless CRON_SECRET is set.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (
    !secret ||
    given.length !== expected.length ||
    !timingSafeEqual(Buffer.from(given), Buffer.from(expected))
  ) {
    return json({ error: { message: "Not found", code: "not_found" } }, { status: 404 });
  }
  try {
    return json(await processOutbox({ limit: 50 }));
  } catch (error) {
    return toErrorResponse(error);
  }
}
