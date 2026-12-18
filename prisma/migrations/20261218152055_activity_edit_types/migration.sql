-- M2: audit edits of tasks and internal notes.
-- New enum values cannot be used in the transaction that adds them, so the activity subject rule
-- that accepts them is replaced in the next migration.
ALTER TYPE "activity_type" ADD VALUE 'TASK_UPDATED';
ALTER TYPE "activity_type" ADD VALUE 'NOTE_UPDATED';
