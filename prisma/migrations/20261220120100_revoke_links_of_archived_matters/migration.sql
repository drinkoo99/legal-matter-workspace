-- Archiving a matter now revokes its client links in the same transaction. This brings matters
-- archived before that change in line: any link of an archived matter that could still be used is
-- revoked. Nothing else changes (requests, signatures and history keep their state), and the
-- statement is idempotent.
UPDATE access_tokens t
   SET revoked_at = now()
 WHERE t.revoked_at IS NULL
   AND t.consumed_at IS NULL
   AND EXISTS (
     SELECT 1
       FROM matters m
       LEFT JOIN document_requests r ON r.id = t.document_request_id
       LEFT JOIN signature_requests s ON s.id = t.signature_request_id
      WHERE m.archived_at IS NOT NULL
        AND m.id = coalesce(r.matter_id, s.matter_id)
   );
