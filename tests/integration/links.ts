import { decryptSecret } from "@/server/email/crypto";
import { pool } from "./helpers";

/**
 * The raw client token of the newest email for a request, decrypted the same way the sender
 * does (tests have no inbox). `template` narrows to one email type.
 */
export async function latestLinkToken(
  target: { documentRequestId?: string; signatureRequestId?: string },
  template?: string,
): Promise<string> {
  const { rows } = await pool.query<{ token_ciphertext: Buffer }>(
    `SELECT o.token_ciphertext FROM email_outbox o
       JOIN access_tokens t ON t.id = o.access_token_id
      WHERE ($1::uuid IS NULL OR t.document_request_id = $1::uuid)
        AND ($2::uuid IS NULL OR t.signature_request_id = $2::uuid)
        AND ($3::text IS NULL OR o.template::text = $3::text)
      ORDER BY o.created_at DESC LIMIT 1`,
    [target.documentRequestId ?? null, target.signatureRequestId ?? null, template ?? null],
  );
  if (!rows[0]) throw new Error("No email with a link was queued");
  return decryptSecret(rows[0].token_ciphertext);
}
