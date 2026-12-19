-- Audit renaming, re-categorising and restoring a document (archiving already has its own type).
-- New enum values cannot be used in the transaction that adds them, so the activity subject rule
-- that accepts this value is replaced in the next migration.
ALTER TYPE "activity_type" ADD VALUE 'DOCUMENT_UPDATED';
