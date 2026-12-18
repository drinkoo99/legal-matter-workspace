-- DropForeignKey
ALTER TABLE "email_outbox" DROP CONSTRAINT "email_outbox_attachment_version_id_fkey";

-- AddForeignKey
ALTER TABLE "email_outbox" ADD CONSTRAINT "email_outbox_matter_id_attachment_version_id_fkey" FOREIGN KEY ("matter_id", "attachment_version_id") REFERENCES "document_versions"("matter_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ============================================================================
-- M1 review fixes (M-1 … M-4, L-1, L-2): additive hardening of the initial integrity rules.
--
-- Ownership proof: services prove which claim / lease they hold by setting a transaction-local
-- setting before writing, e.g. SELECT set_config('docket.signing_claim_id', '<uuid>', true) or
-- set_config('docket.upload_lease_owner', '<uuid>', true). The triggers compare these with the row,
-- so a caller that lost (or never held) the claim cannot commit, whatever its SQL looks like.
--
-- Lock order for writers: request row (signature or document request) → token / session rows.
-- ============================================================================

-- Maximum lease a claim may hold in one step (acquire or renew).
CREATE FUNCTION docket_max_lease() RETURNS interval LANGUAGE sql IMMUTABLE AS $$ SELECT interval '5 minutes' $$;

-- True when the row version was written by the current top-level transaction.
CREATE FUNCTION docket_written_in_current_xact(row_xmin xid) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT row_xmin::text::bigint = (pg_current_xact_id()::text::bigint % 4294967296)
$$;

-- Value of a transaction-local proof setting ('' when unset).
CREATE FUNCTION docket_proof(name text) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting(name, true), '')
$$;

-- ─── L-2: outbox attachment must carry the matter so the composite FK is enforced ───
ALTER TABLE email_outbox ADD CONSTRAINT email_outbox_attachment_has_matter
  CHECK (attachment_version_id IS NULL OR matter_id IS NOT NULL);

-- ─── M-3: access tokens — immutable identity, one-way revocation and consumption ───
CREATE FUNCTION docket_access_token_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'access tokens cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.token_hash, NEW.purpose, NEW.signature_request_id, NEW.document_request_id, NEW.expires_at,
      NEW.created_at)
     IS DISTINCT FROM
     (OLD.token_hash, OLD.purpose, OLD.signature_request_id, OLD.document_request_id, OLD.expires_at,
      OLD.created_at) THEN
    RAISE EXCEPTION 'the hash, purpose, target and expiry of an access token are immutable'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'token revocation is permanent' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at THEN
    RAISE EXCEPTION 'token consumption is permanent' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER access_tokens_guard
  BEFORE UPDATE OR DELETE ON access_tokens
  FOR EACH ROW EXECUTE FUNCTION docket_access_token_guard();

-- ─── M-1, M-2, M-3: signature requests ───────────────────────────────────────
CREATE OR REPLACE FUNCTION docket_signature_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  src document_versions%ROWTYPE;
  out_v document_versions%ROWTYPE;
  tok access_tokens%ROWTYPE;
  to_signed boolean;
  claim_changed boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'signature requests cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT ((NEW.signer_type = 'CLIENT' AND NEW.status = 'SENT')
         OR (NEW.signer_type = 'ADMIN' AND NEW.status = 'SIGNED')) THEN
      RAISE EXCEPTION 'invalid initial status % for % signer', NEW.status, NEW.signer_type
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.signer_type = 'CLIENT' AND (
         NEW.viewed_at IS NOT NULL OR NEW.started_at IS NOT NULL OR NEW.revoked_at IS NOT NULL
      OR NEW.signing_claim_id IS NOT NULL OR NEW.access_token_id IS NOT NULL
      OR num_nonnulls(NEW.signed_at, NEW.signed_sha256, NEW.signature_method, NEW.signer_full_name,
                      NEW.consent_text, NEW.consent_at, NEW.signature_image_sha256, NEW.signer_ip,
                      NEW.signer_user_agent) > 0) THEN
      RAISE EXCEPTION 'a new client signature request carries no progress, claim or evidence'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.signer_type = 'CLIENT' AND NEW.expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION 'a signature request cannot be created already expired' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.signer_type = 'ADMIN' AND (
         NEW.signing_claim_id IS NULL
      OR docket_proof('docket.signing_claim_id') <> NEW.signing_claim_id::text
      OR NEW.signing_claim_expires_at <= clock_timestamp()
      OR NEW.signing_claim_expires_at > clock_timestamp() + docket_max_lease()) THEN
      RAISE EXCEPTION 'admin signing requires a valid claim held by this transaction'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF OLD.status IN ('SIGNED', 'REVOKED') THEN
      RAISE EXCEPTION 'signature request % is final (%) and cannot be changed', OLD.id, OLD.status
        USING ERRCODE = 'restrict_violation';
    END IF;

    -- M-2: everything fixed at creation stays fixed.
    IF (NEW.matter_id, NEW.document_id, NEW.document_version_id, NEW.source_sha256, NEW.signer_type,
        NEW.signer_name, NEW.signer_email, NEW.client_id, NEW.signer_admin_id, NEW.admin_session_id,
        NEW.requested_by_id, NEW.message, NEW.field_page, NEW.field_x, NEW.field_y, NEW.field_width,
        NEW.field_height, NEW.sent_at, NEW.created_at)
       IS DISTINCT FROM
       (OLD.matter_id, OLD.document_id, OLD.document_version_id, OLD.source_sha256, OLD.signer_type,
        OLD.signer_name, OLD.signer_email, OLD.client_id, OLD.signer_admin_id, OLD.admin_session_id,
        OLD.requested_by_id, OLD.message, OLD.field_page, OLD.field_x, OLD.field_y, OLD.field_width,
        OLD.field_height, OLD.sent_at, OLD.created_at) THEN
      RAISE EXCEPTION 'document, version, source hash, signer, field placement and request details are fixed'
        USING ERRCODE = 'restrict_violation';
    END IF;
    -- The link expiry may only be extended (when a link is reissued), never shortened or cleared.
    IF NEW.expires_at IS DISTINCT FROM OLD.expires_at
       AND (NEW.expires_at IS NULL OR OLD.expires_at IS NULL OR NEW.expires_at < OLD.expires_at) THEN
      RAISE EXCEPTION 'the expiry of a signature request may only be extended' USING ERRCODE = 'restrict_violation';
    END IF;

    IF NEW.status <> OLD.status AND NOT (
         (OLD.status = 'SENT' AND NEW.status IN ('VIEWED', 'REVOKED'))
      OR (OLD.status = 'VIEWED' AND NEW.status IN ('STARTED', 'REVOKED'))
      OR (OLD.status = 'STARTED' AND NEW.status IN ('SIGNED', 'REVOKED'))
    ) THEN
      RAISE EXCEPTION 'signature request transition % -> % is not allowed', OLD.status, NEW.status
        USING ERRCODE = 'check_violation';
    END IF;

    -- Lifecycle timestamps are written once, by their own transition.
    IF NEW.viewed_at IS DISTINCT FROM OLD.viewed_at AND NOT (OLD.status = 'SENT' AND NEW.status = 'VIEWED') THEN
      RAISE EXCEPTION 'viewed_at is set only by SENT -> VIEWED' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.started_at IS DISTINCT FROM OLD.started_at AND NOT (OLD.status = 'VIEWED' AND NEW.status = 'STARTED') THEN
      RAISE EXCEPTION 'started_at is set only by VIEWED -> STARTED' USING ERRCODE = 'restrict_violation';
    END IF;
    IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at AND NEW.status <> 'REVOKED' THEN
      RAISE EXCEPTION 'revoked_at is set only by revocation' USING ERRCODE = 'restrict_violation';
    END IF;

    to_signed := NEW.status = 'SIGNED';
    -- Evidence, credential and output are written only by the transition to SIGNED.
    IF NOT to_signed AND
       (NEW.signed_at, NEW.signed_sha256, NEW.signature_method, NEW.signer_full_name, NEW.consent_text,
        NEW.consent_at, NEW.signature_image_sha256, NEW.signer_ip, NEW.signer_user_agent,
        NEW.access_token_id, NEW.access_token_purpose, NEW.signed_version_id)
       IS DISTINCT FROM
       (OLD.signed_at, OLD.signed_sha256, OLD.signature_method, OLD.signer_full_name, OLD.consent_text,
        OLD.consent_at, OLD.signature_image_sha256, OLD.signer_ip, OLD.signer_user_agent,
        OLD.access_token_id, OLD.access_token_purpose, OLD.signed_version_id) THEN
      RAISE EXCEPTION 'signing evidence is written only when the request becomes SIGNED'
        USING ERRCODE = 'restrict_violation';
    END IF;

    -- M-1: signing claims.
    claim_changed := NEW.signing_claim_id IS DISTINCT FROM OLD.signing_claim_id;
    IF to_signed THEN
      IF claim_changed OR NEW.signing_claim_expires_at IS DISTINCT FROM OLD.signing_claim_expires_at THEN
        RAISE EXCEPTION 'the signing claim cannot change in the transition to SIGNED'
          USING ERRCODE = 'check_violation';
      END IF;
      IF OLD.signing_claim_id IS NULL OR OLD.signing_claim_expires_at <= clock_timestamp()
         OR docket_proof('docket.signing_claim_id') <> OLD.signing_claim_id::text THEN
        RAISE EXCEPTION 'signing requires an unexpired claim held by this transaction'
          USING ERRCODE = 'check_violation';
      END IF;
    ELSIF claim_changed THEN
      -- Acquire: only when unclaimed or the previous claim has expired; the new claim is proven.
      IF NEW.signing_claim_id IS NULL THEN
        RAISE EXCEPTION 'a signing claim cannot be released; it expires' USING ERRCODE = 'restrict_violation';
      END IF;
      IF OLD.signing_claim_id IS NOT NULL AND OLD.signing_claim_expires_at > clock_timestamp() THEN
        RAISE EXCEPTION 'the request is claimed by another signing attempt' USING ERRCODE = 'check_violation';
      END IF;
      IF NEW.status NOT IN ('VIEWED', 'STARTED')
         OR docket_proof('docket.signing_claim_id') <> NEW.signing_claim_id::text
         OR NEW.signing_claim_expires_at <= clock_timestamp()
         OR NEW.signing_claim_expires_at > clock_timestamp() + docket_max_lease() THEN
        RAISE EXCEPTION 'invalid signing claim acquisition' USING ERRCODE = 'check_violation';
      END IF;
    ELSIF NEW.signing_claim_expires_at IS DISTINCT FROM OLD.signing_claim_expires_at THEN
      -- Renew: same claim id, still valid, held by this transaction, bounded.
      IF OLD.signing_claim_expires_at <= clock_timestamp()
         OR docket_proof('docket.signing_claim_id') <> OLD.signing_claim_id::text
         OR NEW.signing_claim_expires_at <= clock_timestamp()
         OR NEW.signing_claim_expires_at > clock_timestamp() + docket_max_lease() THEN
        RAISE EXCEPTION 'invalid signing claim renewal' USING ERRCODE = 'check_violation';
      END IF;
    END IF;

    -- M-3: the client's link must be live at the moment of signing (row locked until commit).
    IF to_signed AND NEW.signer_type = 'CLIENT' THEN
      SELECT * INTO tok FROM access_tokens WHERE id = NEW.access_token_id FOR SHARE;
      IF tok.id IS NULL OR tok.revoked_at IS NOT NULL OR tok.consumed_at IS NOT NULL
         OR tok.expires_at <= clock_timestamp() OR NEW.expires_at <= clock_timestamp() THEN
        RAISE EXCEPTION 'the signing link is revoked, used or expired' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  END IF;

  -- M-2: hashes are bound to the real versions; a signed copy is never a signing source.
  SELECT * INTO src FROM document_versions WHERE id = NEW.document_version_id;
  IF src.kind = 'SIGNED' THEN
    RAISE EXCEPTION 'a signed version cannot be signed again' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.source_sha256 IS DISTINCT FROM src.sha256 THEN
    RAISE EXCEPTION 'source_sha256 does not match the source version' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.signed_version_id IS NOT NULL THEN
    SELECT * INTO out_v FROM document_versions WHERE id = NEW.signed_version_id;
    IF out_v.kind IS DISTINCT FROM 'SIGNED' OR out_v.parent_version_id IS DISTINCT FROM NEW.document_version_id THEN
      RAISE EXCEPTION 'signed output must be a SIGNED version whose parent is the signed source version'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.signed_sha256 IS DISTINCT FROM out_v.sha256 THEN
      RAISE EXCEPTION 'signed_sha256 does not match the signed version' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END $$;

-- Commit-time re-check (deferred): claim still held and valid; client link still valid.
CREATE OR REPLACE FUNCTION docket_signature_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur signature_requests%ROWTYPE;
  sess admin_sessions%ROWTYPE;
  tok access_tokens%ROWTYPE;
BEGIN
  SELECT * INTO cur FROM signature_requests WHERE id = NEW.id;
  IF cur.status <> 'SIGNED' THEN
    RETURN NULL;
  END IF;
  IF cur.signing_claim_expires_at IS NULL OR cur.signing_claim_expires_at <= clock_timestamp()
     OR docket_proof('docket.signing_claim_id') <> cur.signing_claim_id::text THEN
    RAISE EXCEPTION 'signing claim for % is no longer held; the signature cannot be committed', cur.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF cur.signer_type = 'CLIENT' THEN
    SELECT * INTO tok FROM access_tokens WHERE id = cur.access_token_id;
    -- Consumption by this same transaction is expected; revocation or expiry is not.
    IF tok.revoked_at IS NOT NULL OR tok.expires_at <= clock_timestamp()
       OR cur.expires_at <= clock_timestamp()
       OR (tok.consumed_at IS NOT NULL AND NOT docket_written_in_current_xact(tok.xmin)) THEN
      RAISE EXCEPTION 'the signing link became invalid before commit' USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    SELECT * INTO sess FROM admin_sessions WHERE id = cur.admin_session_id;
    IF sess.id IS NULL OR sess.admin_user_id <> cur.signer_admin_id OR sess.revoked_at IS NOT NULL
       OR sess.expires_at <= clock_timestamp() OR sess.idle_expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION 'admin session is not a valid session of the signing administrator'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;

-- ─── M-4: document requests — leaving SUBMITTED needs this transaction's session outcome ───
CREATE OR REPLACE FUNCTION docket_document_request_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF (NEW.matter_id, NEW.requested_by_id, NEW.created_at) IS DISTINCT FROM (OLD.matter_id, OLD.requested_by_id, OLD.created_at) THEN
    RAISE EXCEPTION 'the matter, requester and creation time of a document request are fixed'
      USING ERRCODE = 'restrict_violation';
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

  -- At the last commit this SUBMITTED request had exactly one VALIDATING session. Leaving SUBMITTED
  -- therefore requires that session's outcome to have been written by this very transaction.
  IF OLD.status = 'SUBMITTED' AND NEW.status = 'NEEDS_REVIEW' THEN
    IF NOT EXISTS (
      SELECT 1 FROM upload_sessions s
       WHERE s.document_request_id = NEW.id AND s.status = 'FINALIZED'
         AND docket_written_in_current_xact(s.xmin)) THEN
      RAISE EXCEPTION 'NEEDS_REVIEW requires the submitted upload to be finalised in this transaction'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status = 'SUBMITTED' AND NEW.status <> 'SUBMITTED' THEN
    IF NOT EXISTS (
      SELECT 1 FROM upload_sessions s
       WHERE s.document_request_id = NEW.id AND s.status IN ('REJECTED', 'EXPIRED')
         AND docket_written_in_current_xact(s.xmin)) THEN
      RAISE EXCEPTION 'reverting a submission requires the upload to be rejected or expired in this transaction'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- ─── L-1: upload sessions — lease ownership and expiry enforced by the database ───
CREATE OR REPLACE FUNCTION docket_upload_session_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'upload sessions cannot be deleted' USING ERRCODE = 'restrict_violation';
  END IF;
  -- Lock order: the document request row first (see header).
  IF NEW.document_request_id IS NOT NULL THEN
    PERFORM 1 FROM document_requests WHERE id = NEW.document_request_id FOR UPDATE;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'PENDING' OR NEW.lease_owner IS NOT NULL OR NEW.final_storage_key IS NOT NULL
       OR NEW.finalized_version_id IS NOT NULL OR NEW.claimed_at IS NOT NULL THEN
      RAISE EXCEPTION 'upload sessions must start as PENDING without lease, key or version'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION 'an upload session cannot be created already expired' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status IN ('FINALIZED', 'REJECTED', 'EXPIRED') THEN
    RAISE EXCEPTION 'upload session % is final (%) and cannot be changed', OLD.id, OLD.status
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF (NEW.purpose, NEW.matter_id, NEW.document_request_id, NEW.document_id, NEW.access_token_id,
      NEW.created_by_admin_id, NEW.staging_key, NEW.declared_file_name, NEW.declared_size_bytes,
      NEW.expires_at, NEW.created_at)
     IS DISTINCT FROM
     (OLD.purpose, OLD.matter_id, OLD.document_request_id, OLD.document_id, OLD.access_token_id,
      OLD.created_by_admin_id, OLD.staging_key, OLD.declared_file_name, OLD.declared_size_bytes,
      OLD.expires_at, OLD.created_at) THEN
    RAISE EXCEPTION 'the target, token, staging key, declared file and expiry of an upload session are fixed'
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

  IF OLD.status = 'PENDING' AND NEW.status = 'VALIDATING' THEN
    -- Claim: the claimer proves the lease owner it sets; bounded lease; upload window still open.
    IF docket_proof('docket.upload_lease_owner') <> NEW.lease_owner::text
       OR NEW.lease_expires_at <= clock_timestamp()
       OR NEW.lease_expires_at > clock_timestamp() + docket_max_lease()
       OR OLD.expires_at <= clock_timestamp() THEN
      RAISE EXCEPTION 'invalid upload claim' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status = 'PENDING' AND NEW.status = 'EXPIRED' THEN
    IF OLD.expires_at > clock_timestamp() THEN
      RAISE EXCEPTION 'a pending upload can only be expired after its upload window closed'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status = 'VALIDATING' AND NEW.status = 'EXPIRED' THEN
    -- Cleanup may only take a session whose lease has lapsed.
    IF OLD.lease_expires_at > clock_timestamp() THEN
      RAISE EXCEPTION 'cannot expire an upload whose lease is still held' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status = 'VALIDATING' THEN
    -- FINALIZED, REJECTED, or a renewal while VALIDATING: only the current, unexpired lease owner.
    IF docket_proof('docket.upload_lease_owner') <> OLD.lease_owner::text
       OR OLD.lease_expires_at <= clock_timestamp()
       OR NEW.lease_owner IS DISTINCT FROM OLD.lease_owner THEN
      RAISE EXCEPTION 'only the current lease owner can renew, finalise or reject this upload'
        USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status = 'VALIDATING' AND NEW.lease_expires_at IS DISTINCT FROM OLD.lease_expires_at
       AND (NEW.lease_expires_at <= clock_timestamp()
            OR NEW.lease_expires_at > clock_timestamp() + docket_max_lease()) THEN
      RAISE EXCEPTION 'invalid upload lease renewal' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW.status IN ('FINALIZED', 'REJECTED') AND NEW.lease_expires_at IS DISTINCT FROM OLD.lease_expires_at THEN
      RAISE EXCEPTION 'the lease cannot change while finalising or rejecting' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF OLD.status = 'PENDING' AND (NEW.lease_owner IS NOT NULL OR NEW.lease_expires_at IS NOT NULL) THEN
    RAISE EXCEPTION 'a lease is only taken by claiming the upload' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;

-- Commit-time (deferred) check of a finalisation: lease still held by this transaction, and the
-- version is exactly the one this session was allowed to produce.
CREATE OR REPLACE FUNCTION docket_upload_finalize_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur upload_sessions%ROWTYPE;
  v document_versions%ROWTYPE;
  req_document uuid;
BEGIN
  SELECT * INTO cur FROM upload_sessions WHERE id = NEW.id;
  IF cur.status <> 'FINALIZED' THEN
    RETURN NULL;
  END IF;
  IF cur.lease_expires_at IS NULL OR cur.lease_expires_at <= clock_timestamp()
     OR docket_proof('docket.upload_lease_owner') <> cur.lease_owner::text THEN
    RAISE EXCEPTION 'upload lease for session % is no longer held; finalisation cannot be committed', cur.id
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO v FROM document_versions WHERE id = cur.finalized_version_id;
  IF v.storage_key IS DISTINCT FROM cur.final_storage_key OR v.matter_id IS DISTINCT FROM cur.matter_id
     OR NOT docket_written_in_current_xact(v.xmin) THEN
    RAISE EXCEPTION 'the finalised version must be created by this finalisation under the reserved key'
      USING ERRCODE = 'check_violation';
  END IF;
  IF cur.document_id IS NOT NULL AND v.document_id IS DISTINCT FROM cur.document_id THEN
    RAISE EXCEPTION 'the finalised version belongs to a different document' USING ERRCODE = 'check_violation';
  END IF;
  IF cur.purpose = 'CLIENT_REQUEST' THEN
    SELECT document_id INTO req_document FROM document_requests WHERE id = cur.document_request_id;
    IF v.kind <> 'CLIENT_UPLOAD' OR v.document_request_id IS DISTINCT FROM cur.document_request_id
       OR v.document_id IS DISTINCT FROM req_document THEN
      RAISE EXCEPTION 'a client upload must produce a CLIENT_UPLOAD version of the request''s document'
        USING ERRCODE = 'check_violation';
    END IF;
  ELSE
    IF v.kind <> 'ORIGINAL' OR v.uploaded_by_admin_id IS DISTINCT FROM cur.created_by_admin_id THEN
      RAISE EXCEPTION 'a firm upload must produce an ORIGINAL version uploaded by the session''s administrator'
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END $$;
