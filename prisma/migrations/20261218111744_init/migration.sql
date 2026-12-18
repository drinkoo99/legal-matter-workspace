-- CreateEnum
CREATE TYPE "matter_status" AS ENUM ('OPEN', 'ON_HOLD', 'CLOSED');

-- CreateEnum
CREATE TYPE "matter_priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "document_category" AS ENUM ('LEASE', 'CORPORATE', 'DUE_DILIGENCE', 'ENGAGEMENT', 'CORRESPONDENCE', 'OTHER');

-- CreateEnum
CREATE TYPE "document_origin" AS ENUM ('FIRM', 'CLIENT');

-- CreateEnum
CREATE TYPE "version_kind" AS ENUM ('ORIGINAL', 'CLIENT_UPLOAD', 'SIGNED');

-- CreateEnum
CREATE TYPE "upload_purpose" AS ENUM ('FIRM_DOCUMENT', 'CLIENT_REQUEST');

-- CreateEnum
CREATE TYPE "upload_status" AS ENUM ('PENDING', 'VALIDATING', 'FINALIZED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "document_request_status" AS ENUM ('REQUESTED', 'SUBMITTED', 'NEEDS_REVIEW', 'CHANGES_REQUESTED', 'ACCEPTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "signature_request_status" AS ENUM ('SENT', 'VIEWED', 'STARTED', 'SIGNED', 'REVOKED');

-- CreateEnum
CREATE TYPE "signer_type" AS ENUM ('CLIENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "signature_method" AS ENUM ('TYPED', 'DRAWN');

-- CreateEnum
CREATE TYPE "token_purpose" AS ENUM ('SIGN', 'UPLOAD', 'SIGNED_COPY_DOWNLOAD');

-- CreateEnum
CREATE TYPE "actor_type" AS ENUM ('ADMIN', 'CLIENT', 'SYSTEM');

-- CreateEnum
CREATE TYPE "email_status" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "email_template" AS ENUM ('SIGNATURE_INVITATION', 'SIGNATURE_REMINDER', 'SIGNED_COPY', 'DOCUMENT_REQUEST', 'DOCUMENT_REQUEST_REMINDER', 'CHANGES_REQUESTED', 'ADMIN_UPLOAD_RECEIVED', 'ADMIN_DOCUMENT_SIGNED');

-- CreateEnum
CREATE TYPE "activity_type" AS ENUM ('MATTER_CREATED', 'MATTER_UPDATED', 'MATTER_ARCHIVED', 'TASK_CREATED', 'TASK_COMPLETED', 'TASK_REOPENED', 'NOTE_ADDED', 'DOCUMENT_UPLOADED', 'DOCUMENT_VERSION_ADDED', 'DOCUMENT_ARCHIVED', 'REQUEST_CREATED', 'REQUEST_SUBMITTED', 'REQUEST_VALIDATION_FAILED', 'REQUEST_READY_FOR_REVIEW', 'REQUEST_ACCEPTED', 'REQUEST_CHANGES_REQUESTED', 'REQUEST_CANCELLED', 'REQUEST_REMINDER_SENT', 'SIGNATURE_SENT', 'SIGNATURE_VIEWED', 'SIGNATURE_STARTED', 'SIGNATURE_SIGNED', 'SIGNATURE_REVOKED', 'SIGNATURE_REMINDER_SENT', 'LINK_REISSUED');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "last_login_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_sessions" (
    "id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "admin_user_id" UUID NOT NULL,
    "rotated_from_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idle_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "ip" INET,
    "user_agent" TEXT,

    CONSTRAINT "admin_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_attempts" (
    "id" UUID NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "succeeded" BOOLEAN NOT NULL,
    "attempted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "login_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "contact_name" TEXT NOT NULL,
    "contact_title" TEXT,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matter_reference_counters" (
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL,

    CONSTRAINT "matter_reference_counters_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "matters" (
    "id" UUID NOT NULL,
    "reference" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "practice_area" TEXT NOT NULL,
    "status" "matter_status" NOT NULL DEFAULT 'OPEN',
    "priority" "matter_priority" NOT NULL DEFAULT 'MEDIUM',
    "opened_on" DATE NOT NULL,
    "client_id" UUID NOT NULL,
    "created_by_id" UUID NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "matters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matter_key_dates" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "is_deadline" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "matter_key_dates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "due_on" DATE,
    "completed_at" TIMESTAMPTZ(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notes" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "author_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "category" "document_category" NOT NULL,
    "origin" "document_origin" NOT NULL,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_versions" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_number" INTEGER NOT NULL,
    "kind" "version_kind" NOT NULL,
    "storage_key" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "page_count" INTEGER NOT NULL,
    "uploaded_by_type" "actor_type" NOT NULL,
    "uploaded_by_admin_id" UUID,
    "parent_version_id" UUID,
    "document_request_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "upload_sessions" (
    "id" UUID NOT NULL,
    "purpose" "upload_purpose" NOT NULL,
    "status" "upload_status" NOT NULL DEFAULT 'PENDING',
    "staging_key" TEXT NOT NULL,
    "final_storage_key" TEXT,
    "declared_file_name" TEXT NOT NULL,
    "declared_size_bytes" INTEGER NOT NULL,
    "matter_id" UUID NOT NULL,
    "document_id" UUID,
    "document_request_id" UUID,
    "access_token_id" UUID,
    "created_by_admin_id" UUID,
    "finalized_version_id" UUID,
    "rejection_reason" TEXT,
    "lease_owner" UUID,
    "lease_expires_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "claimed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finalized_at" TIMESTAMPTZ(3),

    CONSTRAINT "upload_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_requests" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "instructions" TEXT,
    "due_on" DATE,
    "status" "document_request_status" NOT NULL DEFAULT 'REQUESTED',
    "submitted_from_status" "document_request_status",
    "document_id" UUID,
    "review_note" TEXT,
    "requested_by_id" UUID NOT NULL,
    "submitted_at" TIMESTAMPTZ(3),
    "reviewed_at" TIMESTAMPTZ(3),
    "accepted_at" TIMESTAMPTZ(3),
    "cancelled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "document_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "signature_requests" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "document_version_id" UUID NOT NULL,
    "source_sha256" CHAR(64) NOT NULL,
    "signer_type" "signer_type" NOT NULL,
    "signer_name" TEXT NOT NULL,
    "signer_email" TEXT,
    "client_id" UUID,
    "signer_admin_id" UUID,
    "admin_session_id" UUID,
    "requested_by_id" UUID NOT NULL,
    "status" "signature_request_status" NOT NULL DEFAULT 'SENT',
    "message" TEXT,
    "field_page" INTEGER NOT NULL,
    "field_x" DOUBLE PRECISION NOT NULL,
    "field_y" DOUBLE PRECISION NOT NULL,
    "field_width" DOUBLE PRECISION NOT NULL,
    "field_height" DOUBLE PRECISION NOT NULL,
    "expires_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "viewed_at" TIMESTAMPTZ(3),
    "started_at" TIMESTAMPTZ(3),
    "signed_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),
    "signing_claim_id" UUID,
    "signing_claim_expires_at" TIMESTAMPTZ(3),
    "signature_method" "signature_method",
    "signer_full_name" TEXT,
    "consent_text" TEXT,
    "consent_at" TIMESTAMPTZ(3),
    "signature_image_sha256" CHAR(64),
    "signed_sha256" CHAR(64),
    "signer_ip" INET,
    "signer_user_agent" TEXT,
    "access_token_id" UUID,
    "access_token_purpose" "token_purpose",
    "signed_version_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "signature_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_tokens" (
    "id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "purpose" "token_purpose" NOT NULL,
    "signature_request_id" UUID,
    "document_request_id" UUID,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "consumed_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activity_events" (
    "id" UUID NOT NULL,
    "matter_id" UUID NOT NULL,
    "type" "activity_type" NOT NULL,
    "actor_type" "actor_type" NOT NULL,
    "actor_admin_id" UUID,
    "actor_label" TEXT NOT NULL,
    "document_id" UUID,
    "document_request_id" UUID,
    "signature_request_id" UUID,
    "task_id" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "activity_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "activity_event_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "href" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_outbox" (
    "id" UUID NOT NULL,
    "matter_id" UUID,
    "template" "email_template" NOT NULL,
    "to_email" TEXT NOT NULL,
    "to_name" TEXT,
    "subject" TEXT NOT NULL,
    "body_html" TEXT NOT NULL,
    "body_text" TEXT NOT NULL,
    "access_token_id" UUID,
    "access_token_purpose" "token_purpose",
    "token_ciphertext" BYTEA,
    "encryption_key_version" INTEGER,
    "attachment_version_id" UUID,
    "status" "email_status" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_until" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "provider_message_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(3),

    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_token_hash_key" ON "admin_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "admin_sessions_admin_user_id_idx" ON "admin_sessions"("admin_user_id");

-- CreateIndex
CREATE INDEX "admin_sessions_expires_at_idx" ON "admin_sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "admin_sessions_id_admin_user_id_key" ON "admin_sessions"("id", "admin_user_id");

-- CreateIndex
CREATE INDEX "login_attempts_key_hash_attempted_at_idx" ON "login_attempts"("key_hash", "attempted_at");

-- CreateIndex
CREATE INDEX "clients_name_idx" ON "clients"("name");

-- CreateIndex
CREATE UNIQUE INDEX "matters_reference_key" ON "matters"("reference");

-- CreateIndex
CREATE INDEX "matters_status_priority_idx" ON "matters"("status", "priority");

-- CreateIndex
CREATE INDEX "matters_client_id_idx" ON "matters"("client_id");

-- CreateIndex
CREATE UNIQUE INDEX "matters_id_client_id_key" ON "matters"("id", "client_id");

-- CreateIndex
CREATE INDEX "matter_key_dates_matter_id_date_idx" ON "matter_key_dates"("matter_id", "date");

-- CreateIndex
CREATE INDEX "tasks_matter_id_completed_at_idx" ON "tasks"("matter_id", "completed_at");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_matter_id_id_key" ON "tasks"("matter_id", "id");

-- CreateIndex
CREATE INDEX "notes_matter_id_created_at_idx" ON "notes"("matter_id", "created_at");

-- CreateIndex
CREATE INDEX "documents_matter_id_idx" ON "documents"("matter_id");

-- CreateIndex
CREATE UNIQUE INDEX "documents_matter_id_id_key" ON "documents"("matter_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_storage_key_key" ON "document_versions"("storage_key");

-- CreateIndex
CREATE INDEX "document_versions_document_request_id_idx" ON "document_versions"("document_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_document_id_version_number_key" ON "document_versions"("document_id", "version_number");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_document_id_id_key" ON "document_versions"("document_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_matter_id_id_key" ON "document_versions"("matter_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_versions_matter_id_document_id_id_key" ON "document_versions"("matter_id", "document_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "upload_sessions_staging_key_key" ON "upload_sessions"("staging_key");

-- CreateIndex
CREATE UNIQUE INDEX "upload_sessions_final_storage_key_key" ON "upload_sessions"("final_storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "upload_sessions_finalized_version_id_key" ON "upload_sessions"("finalized_version_id");

-- CreateIndex
CREATE INDEX "upload_sessions_status_expires_at_idx" ON "upload_sessions"("status", "expires_at");

-- CreateIndex
CREATE INDEX "upload_sessions_access_token_id_created_at_idx" ON "upload_sessions"("access_token_id", "created_at");

-- CreateIndex
CREATE INDEX "upload_sessions_document_request_id_idx" ON "upload_sessions"("document_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "upload_sessions_matter_id_finalized_version_id_key" ON "upload_sessions"("matter_id", "finalized_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "upload_sessions_one_in_flight_per_request" ON "upload_sessions"("document_request_id") WHERE (status = ANY (ARRAY['PENDING'::upload_status, 'VALIDATING'::upload_status]));

-- CreateIndex
CREATE UNIQUE INDEX "document_requests_document_id_key" ON "document_requests"("document_id");

-- CreateIndex
CREATE INDEX "document_requests_matter_id_status_idx" ON "document_requests"("matter_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "document_requests_matter_id_id_key" ON "document_requests"("matter_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_requests_matter_id_document_id_key" ON "document_requests"("matter_id", "document_id");

-- CreateIndex
CREATE UNIQUE INDEX "document_requests_document_id_id_key" ON "document_requests"("document_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "document_requests_id_document_id_key" ON "document_requests"("id", "document_id");

-- CreateIndex
CREATE UNIQUE INDEX "signature_requests_signed_version_id_key" ON "signature_requests"("signed_version_id");

-- CreateIndex
CREATE INDEX "signature_requests_matter_id_status_idx" ON "signature_requests"("matter_id", "status");

-- CreateIndex
CREATE INDEX "signature_requests_document_version_id_idx" ON "signature_requests"("document_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "signature_requests_matter_id_id_key" ON "signature_requests"("matter_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "signature_requests_matter_id_document_id_signed_version_id_key" ON "signature_requests"("matter_id", "document_id", "signed_version_id");

-- CreateIndex
CREATE UNIQUE INDEX "signature_requests_id_access_token_purpose_access_token_id_key" ON "signature_requests"("id", "access_token_purpose", "access_token_id");

-- CreateIndex
CREATE UNIQUE INDEX "signature_requests_one_signer_per_version" ON "signature_requests"("document_version_id") WHERE (status = ANY (ARRAY['SENT'::signature_request_status, 'VIEWED'::signature_request_status, 'STARTED'::signature_request_status, 'SIGNED'::signature_request_status]));

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_token_hash_key" ON "access_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "access_tokens_signature_request_id_idx" ON "access_tokens"("signature_request_id");

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_document_request_id_id_key" ON "access_tokens"("document_request_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_signature_request_id_purpose_id_key" ON "access_tokens"("signature_request_id", "purpose", "id");

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_id_purpose_key" ON "access_tokens"("id", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_one_live_sign_link" ON "access_tokens"("signature_request_id") WHERE (purpose = 'SIGN' AND revoked_at IS NULL AND consumed_at IS NULL);

-- CreateIndex
CREATE UNIQUE INDEX "access_tokens_one_live_upload_link" ON "access_tokens"("document_request_id") WHERE (purpose = 'UPLOAD' AND revoked_at IS NULL AND consumed_at IS NULL);

-- CreateIndex
CREATE INDEX "activity_events_matter_id_created_at_idx" ON "activity_events"("matter_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "notifications_activity_event_id_key" ON "notifications"("activity_event_id");

-- CreateIndex
CREATE INDEX "notifications_unread_idx" ON "notifications"("created_at" DESC) WHERE (read_at IS NULL);

-- CreateIndex
CREATE INDEX "email_outbox_status_next_attempt_at_idx" ON "email_outbox"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "email_outbox_matter_id_idx" ON "email_outbox"("matter_id");

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_user_id_fkey" FOREIGN KEY ("admin_user_id") REFERENCES "admin_users"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_rotated_from_id_fkey" FOREIGN KEY ("rotated_from_id") REFERENCES "admin_sessions"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "matters" ADD CONSTRAINT "matters_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "matters" ADD CONSTRAINT "matters_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "matter_key_dates" ADD CONSTRAINT "matter_key_dates_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE CASCADE ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notes" ADD CONSTRAINT "notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_matter_id_document_id_fkey" FOREIGN KEY ("matter_id", "document_id") REFERENCES "documents"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_uploaded_by_admin_id_fkey" FOREIGN KEY ("uploaded_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_parent_version_id_fkey" FOREIGN KEY ("document_id", "parent_version_id") REFERENCES "document_versions"("document_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_document_request_id_fkey" FOREIGN KEY ("document_id", "document_request_id") REFERENCES "document_requests"("document_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_matter_id_document_id_fkey" FOREIGN KEY ("matter_id", "document_id") REFERENCES "documents"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_matter_id_document_request_id_fkey" FOREIGN KEY ("matter_id", "document_request_id") REFERENCES "document_requests"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_document_request_id_document_id_fkey" FOREIGN KEY ("document_request_id", "document_id") REFERENCES "document_requests"("id", "document_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_document_request_id_access_token_id_fkey" FOREIGN KEY ("document_request_id", "access_token_id") REFERENCES "access_tokens"("document_request_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_created_by_admin_id_fkey" FOREIGN KEY ("created_by_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "upload_sessions" ADD CONSTRAINT "upload_sessions_matter_id_finalized_version_id_fkey" FOREIGN KEY ("matter_id", "finalized_version_id") REFERENCES "document_versions"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_matter_id_document_id_fkey" FOREIGN KEY ("matter_id", "document_id") REFERENCES "documents"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "document_requests" ADD CONSTRAINT "document_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_matter_id_document_id_fkey" FOREIGN KEY ("matter_id", "document_id") REFERENCES "documents"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_matter_id_document_id_document_version__fkey" FOREIGN KEY ("matter_id", "document_id", "document_version_id") REFERENCES "document_versions"("matter_id", "document_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_matter_id_document_id_signed_version_id_fkey" FOREIGN KEY ("matter_id", "document_id", "signed_version_id") REFERENCES "document_versions"("matter_id", "document_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_matter_id_client_id_fkey" FOREIGN KEY ("matter_id", "client_id") REFERENCES "matters"("id", "client_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_signer_admin_id_fkey" FOREIGN KEY ("signer_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_admin_session_id_signer_admin_id_fkey" FOREIGN KEY ("admin_session_id", "signer_admin_id") REFERENCES "admin_sessions"("id", "admin_user_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "signature_requests" ADD CONSTRAINT "signature_requests_id_access_token_purpose_access_token_id_fkey" FOREIGN KEY ("id", "access_token_purpose", "access_token_id") REFERENCES "access_tokens"("signature_request_id", "purpose", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "access_tokens" ADD CONSTRAINT "access_tokens_signature_request_id_fkey" FOREIGN KEY ("signature_request_id") REFERENCES "signature_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "access_tokens" ADD CONSTRAINT "access_tokens_document_request_id_fkey" FOREIGN KEY ("document_request_id") REFERENCES "document_requests"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_actor_admin_id_fkey" FOREIGN KEY ("actor_admin_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_matter_id_document_id_fkey" FOREIGN KEY ("matter_id", "document_id") REFERENCES "documents"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_matter_id_document_request_id_fkey" FOREIGN KEY ("matter_id", "document_request_id") REFERENCES "document_requests"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_matter_id_signature_request_id_fkey" FOREIGN KEY ("matter_id", "signature_request_id") REFERENCES "signature_requests"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "activity_events" ADD CONSTRAINT "activity_events_matter_id_task_id_fkey" FOREIGN KEY ("matter_id", "task_id") REFERENCES "tasks"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_activity_event_id_fkey" FOREIGN KEY ("activity_event_id") REFERENCES "activity_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_matter_id_fkey" FOREIGN KEY ("matter_id") REFERENCES "matters"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_access_token_id_access_token_purpose_fkey" FOREIGN KEY ("access_token_id", "access_token_purpose") REFERENCES "access_tokens"("id", "purpose") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_attachment_version_id_fkey" FOREIGN KEY ("attachment_version_id") REFERENCES "document_versions"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ============================================================================
-- Docket database integrity rules (M1, proposal v4)
-- CHECK constraints and triggers that Prisma cannot express.
-- Appended to the initial migration; every rule is covered by tests/integration.
-- clock_timestamp() is used for lease and session checks so they reflect the real time at
-- commit, not the start of the transaction.
-- ============================================================================

-- ─── Matters & counters ──────────────────────────────────────────────────────
ALTER TABLE matters ADD CONSTRAINT matters_reference_format
  CHECK (reference ~ '^MAT-[0-9]{4}-[0-9]{3,}$');
ALTER TABLE matter_reference_counters ADD CONSTRAINT matter_reference_counters_non_negative
  CHECK (last_value >= 0);
ALTER TABLE admin_sessions ADD CONSTRAINT admin_sessions_expiry_order
  CHECK (expires_at > created_at AND idle_expires_at > created_at);

-- ─── Document versions ───────────────────────────────────────────────────────
ALTER TABLE document_versions ADD CONSTRAINT document_versions_file_facts CHECK (
  mime_type = 'application/pdf'
  AND size_bytes > 0
  AND page_count > 0
  AND version_number >= 1
  AND sha256 ~ '^[0-9a-f]{64}$'
);
ALTER TABLE document_versions ADD CONSTRAINT document_versions_kind_rules CHECK (
  CASE kind
    WHEN 'ORIGINAL' THEN uploaded_by_type = 'ADMIN' AND uploaded_by_admin_id IS NOT NULL
                         AND parent_version_id IS NULL AND document_request_id IS NULL
    WHEN 'CLIENT_UPLOAD' THEN uploaded_by_type = 'CLIENT' AND uploaded_by_admin_id IS NULL
                         AND parent_version_id IS NULL AND document_request_id IS NOT NULL
    WHEN 'SIGNED' THEN uploaded_by_type = 'SYSTEM' AND uploaded_by_admin_id IS NULL
                         AND parent_version_id IS NOT NULL AND document_request_id IS NULL
    ELSE false
  END
);

-- ─── Upload sessions ─────────────────────────────────────────────────────────
ALTER TABLE upload_sessions ADD CONSTRAINT upload_sessions_purpose_rules CHECK (
  CASE purpose
    WHEN 'CLIENT_REQUEST' THEN document_request_id IS NOT NULL AND access_token_id IS NOT NULL
                               AND created_by_admin_id IS NULL
    WHEN 'FIRM_DOCUMENT' THEN created_by_admin_id IS NOT NULL AND access_token_id IS NULL
                               AND document_request_id IS NULL
    ELSE false
  END
);
ALTER TABLE upload_sessions ADD CONSTRAINT upload_sessions_status_rules CHECK (
  declared_size_bytes > 0
  AND (status <> 'VALIDATING' OR (lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL
                                  AND final_storage_key IS NOT NULL AND claimed_at IS NOT NULL))
  AND (status = 'FINALIZED') = (finalized_version_id IS NOT NULL)
  AND (status <> 'FINALIZED' OR (final_storage_key IS NOT NULL AND finalized_at IS NOT NULL))
  AND (status <> 'REJECTED' OR rejection_reason IS NOT NULL)
  AND (lease_owner IS NULL) = (lease_expires_at IS NULL)
);

-- ─── Document requests ───────────────────────────────────────────────────────
ALTER TABLE document_requests ADD CONSTRAINT document_requests_status_rules CHECK (
  (status = 'SUBMITTED') = (submitted_from_status IS NOT NULL)
  AND (submitted_from_status IS NULL OR submitted_from_status IN ('REQUESTED', 'CHANGES_REQUESTED'))
  AND (status <> 'SUBMITTED' OR submitted_at IS NOT NULL)
  AND (status NOT IN ('NEEDS_REVIEW', 'ACCEPTED') OR document_id IS NOT NULL)
  AND (status <> 'ACCEPTED' OR (accepted_at IS NOT NULL AND reviewed_at IS NOT NULL))
  AND (status <> 'CHANGES_REQUESTED' OR (review_note IS NOT NULL AND reviewed_at IS NOT NULL))
  AND (status <> 'CANCELLED' OR cancelled_at IS NOT NULL)
);

-- ─── Signature requests ──────────────────────────────────────────────────────
ALTER TABLE signature_requests ADD CONSTRAINT signature_requests_field_on_page CHECK (
  field_page >= 1
  AND field_x >= 0 AND field_y >= 0
  AND field_width > 0 AND field_height > 0
  AND field_x + field_width <= 1
  AND field_y + field_height <= 1
);
ALTER TABLE signature_requests ADD CONSTRAINT signature_requests_hash_format CHECK (
  source_sha256 ~ '^[0-9a-f]{64}$'
  AND (signature_image_sha256 IS NULL OR signature_image_sha256 ~ '^[0-9a-f]{64}$')
  AND (signed_sha256 IS NULL OR signed_sha256 ~ '^[0-9a-f]{64}$')
);
ALTER TABLE signature_requests ADD CONSTRAINT signature_requests_signer_rules CHECK (
  CASE signer_type
    WHEN 'CLIENT' THEN signer_email IS NOT NULL AND expires_at IS NOT NULL AND client_id IS NOT NULL
                       AND signer_admin_id IS NULL AND admin_session_id IS NULL
    WHEN 'ADMIN' THEN signer_admin_id IS NOT NULL AND client_id IS NULL
                       AND access_token_id IS NULL AND access_token_purpose IS NULL
    ELSE false
  END
);
-- Nullable composite FKs are only enforced when every column is set: require both-or-neither.
ALTER TABLE signature_requests ADD CONSTRAINT signature_requests_composite_fk_completeness CHECK (
  (access_token_id IS NULL) = (access_token_purpose IS NULL)
  AND (access_token_purpose IS NULL OR access_token_purpose = 'SIGN')
  AND (admin_session_id IS NULL OR signer_admin_id IS NOT NULL)
  AND (signing_claim_id IS NULL) = (signing_claim_expires_at IS NULL)
);
ALTER TABLE signature_requests ADD CONSTRAINT signature_requests_status_rules CHECK (
  (status = 'SIGNED') = (signed_version_id IS NOT NULL)
  AND (status <> 'REVOKED' OR revoked_at IS NOT NULL)
  AND (status NOT IN ('VIEWED', 'STARTED') OR viewed_at IS NOT NULL)
  AND (status <> 'STARTED' OR started_at IS NOT NULL)
);
-- Evidence required for every SIGNED request (client and admin).
ALTER TABLE signature_requests ADD CONSTRAINT signature_requests_signed_evidence CHECK (
  status <> 'SIGNED' OR (
    signed_at IS NOT NULL
    AND signed_sha256 IS NOT NULL
    AND signature_method IS NOT NULL
    AND signer_full_name IS NOT NULL AND length(btrim(signer_full_name)) > 0
    AND signature_image_sha256 IS NOT NULL
    AND consent_text IS NOT NULL AND length(btrim(consent_text)) > 0
    AND consent_at IS NOT NULL
    AND signer_ip IS NOT NULL
    AND signer_user_agent IS NOT NULL
    AND signing_claim_id IS NOT NULL
    AND (signer_type <> 'CLIENT' OR (access_token_id IS NOT NULL AND viewed_at IS NOT NULL
                                     AND started_at IS NOT NULL))
    AND (signer_type <> 'ADMIN' OR admin_session_id IS NOT NULL)
  )
);
ALTER TABLE signature_requests ADD CONSTRAINT signature_requests_timestamp_order CHECK (
  (sent_at IS NULL OR viewed_at IS NULL OR sent_at <= viewed_at)
  AND (viewed_at IS NULL OR started_at IS NULL OR viewed_at <= started_at)
  AND (started_at IS NULL OR consent_at IS NULL OR started_at <= consent_at)
  AND (consent_at IS NULL OR signed_at IS NULL OR consent_at <= signed_at)
);

-- ─── Access tokens ───────────────────────────────────────────────────────────
ALTER TABLE access_tokens ADD CONSTRAINT access_tokens_target_matches_purpose CHECK (
  CASE purpose
    WHEN 'SIGN' THEN signature_request_id IS NOT NULL AND document_request_id IS NULL
    WHEN 'SIGNED_COPY_DOWNLOAD' THEN signature_request_id IS NOT NULL AND document_request_id IS NULL
    WHEN 'UPLOAD' THEN document_request_id IS NOT NULL AND signature_request_id IS NULL
    ELSE false
  END
  AND token_hash ~ '^[0-9a-f]{64}$'
);

-- ─── Email outbox ────────────────────────────────────────────────────────────
ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_token_rules CHECK (
  (access_token_id IS NULL) = (access_token_purpose IS NULL)
  AND (access_token_purpose IS NULL OR access_token_purpose IN ('SIGN', 'UPLOAD'))
  AND (token_ciphertext IS NULL OR (access_token_id IS NOT NULL AND encryption_key_version IS NOT NULL))
  AND (status <> 'SENT' OR sent_at IS NOT NULL)
  AND attempts >= 0
);

-- ─── Activity events: one rule per type, unknown types rejected ──────────────
ALTER TABLE activity_events ADD CONSTRAINT activity_events_actor_rules CHECK (
  (actor_type = 'ADMIN') = (actor_admin_id IS NOT NULL)
);
ALTER TABLE activity_events ADD CONSTRAINT activity_events_subject_rules CHECK (
  num_nonnulls(document_id, document_request_id, signature_request_id, task_id) <= 1
  AND CASE
    WHEN type IN ('MATTER_CREATED', 'MATTER_UPDATED', 'MATTER_ARCHIVED', 'NOTE_ADDED')
      THEN num_nonnulls(document_id, document_request_id, signature_request_id, task_id) = 0
    WHEN type IN ('TASK_CREATED', 'TASK_COMPLETED', 'TASK_REOPENED')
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

-- ============================================================================
-- Triggers
-- ============================================================================

-- Append-only / immutable tables.
CREATE FUNCTION docket_reject_modification() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed: rows are immutable', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER document_versions_immutable
  BEFORE UPDATE OR DELETE ON document_versions
  FOR EACH ROW EXECUTE FUNCTION docket_reject_modification();

CREATE TRIGGER activity_events_append_only
  BEFORE UPDATE OR DELETE ON activity_events
  FOR EACH ROW EXECUTE FUNCTION docket_reject_modification();

-- ─── Signature requests: insert rules, transitions, provenance ──────────────
CREATE FUNCTION docket_signature_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  src_kind version_kind;
  out_kind version_kind;
  out_parent uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'signature requests cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Client requests start as SENT; admin signing is recorded directly as SIGNED.
    IF NOT ((NEW.signer_type = 'CLIENT' AND NEW.status = 'SENT')
         OR (NEW.signer_type = 'ADMIN' AND NEW.status = 'SIGNED')) THEN
      RAISE EXCEPTION 'invalid initial status % for % signer', NEW.status, NEW.signer_type
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF OLD.status IN ('SIGNED', 'REVOKED') THEN
      RAISE EXCEPTION 'signature request % is final (%) and cannot be changed', OLD.id, OLD.status
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.document_version_id <> OLD.document_version_id OR NEW.document_id <> OLD.document_id
       OR NEW.matter_id <> OLD.matter_id OR NEW.signer_type <> OLD.signer_type THEN
      RAISE EXCEPTION 'the document, version, matter and signer type of a signature request are fixed'
        USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.status <> OLD.status AND NOT (
         (OLD.status = 'SENT' AND NEW.status IN ('VIEWED', 'REVOKED'))
      OR (OLD.status = 'VIEWED' AND NEW.status IN ('STARTED', 'REVOKED'))
      OR (OLD.status = 'STARTED' AND NEW.status IN ('SIGNED', 'REVOKED'))
    ) THEN
      RAISE EXCEPTION 'signature request transition % -> % is not allowed', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- A signed copy can never be the source of another signature (one signer per PDF).
  SELECT kind INTO src_kind FROM document_versions WHERE id = NEW.document_version_id;
  IF src_kind = 'SIGNED' THEN
    RAISE EXCEPTION 'a signed version cannot be signed again' USING ERRCODE = 'check_violation';
  END IF;

  -- The signed output must be a SIGNED version derived from this request's exact source version.
  IF NEW.signed_version_id IS NOT NULL THEN
    SELECT kind, parent_version_id INTO out_kind, out_parent
      FROM document_versions WHERE id = NEW.signed_version_id;
    IF out_kind IS DISTINCT FROM 'SIGNED' OR out_parent IS DISTINCT FROM NEW.document_version_id THEN
      RAISE EXCEPTION 'signed output must be a SIGNED version whose parent is the signed source version'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER signature_requests_guard
  BEFORE INSERT OR UPDATE OR DELETE ON signature_requests
  FOR EACH ROW EXECUTE FUNCTION docket_signature_request_guard();

-- Commit-time checks for a request that becomes SIGNED: the signing claim (lease) must still be
-- valid, and an admin signer's session must belong to them and still be valid.
CREATE FUNCTION docket_signature_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur signature_requests%ROWTYPE;
  sess admin_sessions%ROWTYPE;
BEGIN
  SELECT * INTO cur FROM signature_requests WHERE id = NEW.id;
  IF cur.status <> 'SIGNED' THEN
    RETURN NULL;
  END IF;
  IF cur.signing_claim_expires_at IS NULL OR cur.signing_claim_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'signing claim for % has expired; the signature cannot be committed', cur.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF cur.signer_type = 'ADMIN' THEN
    SELECT * INTO sess FROM admin_sessions WHERE id = cur.admin_session_id;
    IF sess.id IS NULL OR sess.admin_user_id <> cur.signer_admin_id OR sess.revoked_at IS NOT NULL
       OR sess.expires_at <= clock_timestamp() OR sess.idle_expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION 'admin session is not a valid session of the signing administrator'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER signature_requests_commit_check
  AFTER INSERT OR UPDATE ON signature_requests
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.status = 'SIGNED')
  EXECUTE FUNCTION docket_signature_commit_check();

-- Every SIGNED version must be the output of exactly one signature request (checked at commit,
-- so the version and the request can be written in the same transaction in either order).
CREATE FUNCTION docket_signed_version_has_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM signature_requests WHERE signed_version_id = NEW.id) THEN
    RAISE EXCEPTION 'signed version % is not the output of any signature request', NEW.id
      USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER document_versions_signed_has_request
  AFTER INSERT ON document_versions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.kind = 'SIGNED')
  EXECUTE FUNCTION docket_signed_version_has_request();

-- ─── Document requests: transitions ──────────────────────────────────────────
CREATE FUNCTION docket_document_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'document requests cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'REQUESTED' THEN
      RAISE EXCEPTION 'document requests must start as REQUESTED' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('ACCEPTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'document request % is final (%) and cannot be changed', OLD.id, OLD.status
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.matter_id <> OLD.matter_id THEN
    RAISE EXCEPTION 'the matter of a document request is fixed' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.document_id IS NOT NULL AND NEW.document_id IS DISTINCT FROM OLD.document_id THEN
    RAISE EXCEPTION 'the document of a document request cannot change once set'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'REQUESTED' AND NEW.status IN ('SUBMITTED', 'CANCELLED'))
    OR (OLD.status = 'CHANGES_REQUESTED' AND NEW.status IN ('SUBMITTED', 'CANCELLED'))
    OR (OLD.status = 'SUBMITTED' AND NEW.status = 'NEEDS_REVIEW')
    OR (OLD.status = 'SUBMITTED' AND NEW.status = OLD.submitted_from_status)
    OR (OLD.status = 'NEEDS_REVIEW' AND NEW.status IN ('ACCEPTED', 'CHANGES_REQUESTED'))
  ) THEN
    RAISE EXCEPTION 'document request transition % -> % is not allowed', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER document_requests_guard
  BEFORE INSERT OR UPDATE OR DELETE ON document_requests
  FOR EACH ROW EXECUTE FUNCTION docket_document_request_guard();

-- ─── Upload sessions: transitions + request lock ─────────────────────────────
CREATE FUNCTION docket_upload_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'upload sessions cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  -- Serialise every change that involves a document request (see the commit-time check below).
  IF NEW.document_request_id IS NOT NULL THEN
    PERFORM 1 FROM document_requests WHERE id = NEW.document_request_id FOR UPDATE;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' THEN
      RAISE EXCEPTION 'upload sessions must start as PENDING' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('FINALIZED', 'REJECTED', 'EXPIRED') THEN
    RAISE EXCEPTION 'upload session % is final (%) and cannot be changed', OLD.id, OLD.status
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.purpose <> OLD.purpose OR NEW.matter_id <> OLD.matter_id
     OR NEW.document_request_id IS DISTINCT FROM OLD.document_request_id
     OR NEW.staging_key <> OLD.staging_key THEN
    RAISE EXCEPTION 'purpose, matter, request and staging key of an upload session are fixed'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.final_storage_key IS NOT NULL AND NEW.final_storage_key IS DISTINCT FROM OLD.final_storage_key THEN
    RAISE EXCEPTION 'a reserved final storage key cannot change' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'PENDING' AND NEW.status IN ('VALIDATING', 'EXPIRED'))
    OR (OLD.status = 'VALIDATING' AND NEW.status IN ('FINALIZED', 'REJECTED', 'EXPIRED'))
  ) THEN
    RAISE EXCEPTION 'upload session transition % -> % is not allowed', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER upload_sessions_guard
  BEFORE INSERT OR UPDATE OR DELETE ON upload_sessions
  FOR EACH ROW EXECUTE FUNCTION docket_upload_session_guard();

-- Commit-time check for finalisation: the lease must still be held, and the reserved final key
-- must be the storage key of the version that was created.
CREATE FUNCTION docket_upload_finalize_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur upload_sessions%ROWTYPE;
  version_key text;
BEGIN
  SELECT * INTO cur FROM upload_sessions WHERE id = NEW.id;
  IF cur.status <> 'FINALIZED' THEN
    RETURN NULL;
  END IF;
  IF cur.lease_expires_at IS NULL OR cur.lease_expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'upload lease for session % has expired; finalisation cannot be committed', cur.id
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT storage_key INTO version_key FROM document_versions WHERE id = cur.finalized_version_id;
  IF version_key IS DISTINCT FROM cur.final_storage_key THEN
    RAISE EXCEPTION 'finalised version storage key does not match the reserved final storage key'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER upload_sessions_finalize_commit_check
  AFTER UPDATE ON upload_sessions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.status = 'FINALIZED' AND OLD.status <> 'FINALIZED')
  EXECUTE FUNCTION docket_upload_finalize_commit_check();

-- ─── SUBMITTED ⇔ exactly one VALIDATING client upload session (checked at commit) ───
CREATE FUNCTION docket_check_request_submission(request_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  req_status document_request_status;
  validating_count int;
BEGIN
  SELECT status INTO req_status FROM document_requests WHERE id = request_id;
  SELECT count(*) INTO validating_count FROM upload_sessions
    WHERE document_request_id = request_id AND purpose = 'CLIENT_REQUEST' AND status = 'VALIDATING';
  IF req_status = 'SUBMITTED' AND validating_count <> 1 THEN
    RAISE EXCEPTION 'document request % is SUBMITTED but has % validating upload sessions',
      request_id, validating_count USING ERRCODE = 'check_violation';
  END IF;
  IF req_status IS DISTINCT FROM 'SUBMITTED' AND validating_count > 0 THEN
    RAISE EXCEPTION 'document request % has a validating upload session but is %',
      request_id, req_status USING ERRCODE = 'check_violation';
  END IF;
END $$;

CREATE FUNCTION docket_request_submission_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'document_requests' THEN
    PERFORM docket_check_request_submission(NEW.id);
  ELSIF NEW.document_request_id IS NOT NULL THEN
    PERFORM docket_check_request_submission(NEW.document_request_id);
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER document_requests_submission_consistency
  AFTER INSERT OR UPDATE ON document_requests
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION docket_request_submission_trigger();

CREATE CONSTRAINT TRIGGER upload_sessions_submission_consistency
  AFTER INSERT OR UPDATE ON upload_sessions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION docket_request_submission_trigger();
