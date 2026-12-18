-- M2: extend the per-type activity subject rule with TASK_UPDATED (task subject) and NOTE_UPDATED
-- (matter-level, like NOTE_ADDED). Every other branch is unchanged, and unknown types are still
-- rejected. Replaced in one transaction, so the table is never without the rule.
ALTER TABLE activity_events DROP CONSTRAINT activity_events_subject_rules;
ALTER TABLE activity_events ADD CONSTRAINT activity_events_subject_rules CHECK (
  num_nonnulls(document_id, document_request_id, signature_request_id, task_id) <= 1
  AND CASE
    WHEN type IN ('MATTER_CREATED', 'MATTER_UPDATED', 'MATTER_ARCHIVED', 'NOTE_ADDED', 'NOTE_UPDATED')
      THEN num_nonnulls(document_id, document_request_id, signature_request_id, task_id) = 0
    WHEN type IN ('TASK_CREATED', 'TASK_UPDATED', 'TASK_COMPLETED', 'TASK_REOPENED')
      THEN task_id IS NOT NULL
    WHEN type IN ('DOCUMENT_UPLOADED', 'DOCUMENT_VERSION_ADDED', 'DOCUMENT_ARCHIVED')
      THEN document_id IS NOT NULL
    WHEN type IN ('REQUEST_CREATED', 'REQUEST_SUBMITTED', 'REQUEST_VALIDATION_FAILED',
                  'REQUEST_READY_FOR_REVIEW', 'REQUEST_ACCEPTED', 'REQUEST_CHANGES_REQUESTED',
                  'REQUEST_CANCELLED', 'REQUEST_REMINDER_SENT')
      THEN document_request_id IS NOT NULL
    WHEN type IN ('SIGNATURE_SENT', 'SIGNATURE_VIEWED', 'SIGNATURE_STARTED', 'SIGNATURE_SIGNED',
                  'SIGNATURE_REVOKED', 'SIGNATURE_REMINDER_SENT')
      THEN signature_request_id IS NOT NULL
    WHEN type = 'LINK_REISSUED'
      THEN num_nonnulls(signature_request_id, document_request_id) = 1
           AND document_id IS NULL AND task_id IS NULL
    ELSE false
  END
);
