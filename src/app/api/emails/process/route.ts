import { adminRoute } from "@/server/api-route";
import { processOutbox } from "@/server/email/outbox";
import { ApiError, json } from "@/server/http";

/** "Send pending emails": delivers whatever is due in the outbox now. */
export const POST = adminRoute(async () => {
  try {
    return json(await processOutbox({ limit: 50 }));
  } catch (error) {
    // Usually a configuration problem (provider keys); the message names what is missing.
    throw new ApiError(503, (error as Error).message, "email_unavailable");
  }
});
