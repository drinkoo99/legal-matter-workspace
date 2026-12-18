-- ============================================================================
-- Fix: read xmin as a real system column, never from a %ROWTYPE variable.
--
-- Inside PL/pgSQL, a %ROWTYPE variable filled by SELECT * does not carry the row's real xmin
-- (observed: variable 640, row 16600). Three commit checks compared such a value with the current
-- transaction id. This migration replaces them with versions that select xmin directly from the
-- table, so "written by this transaction" is evaluated on the actual row version.
-- (The document-request guard already selects s.xmin in SQL and is unaffected.)
-- Additive: earlier migrations are left byte-for-byte unchanged.
-- ============================================================================

CREATE OR REPLACE FUNCTION docket_signature_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur signature_requests%ROWTYPE;
  sess admin_sessions%ROWTYPE;
  tok access_tokens%ROWTYPE;
  tok_written_now boolean;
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
    SELECT docket_written_in_current_xact(a.xmin) INTO tok_written_now
      FROM access_tokens a WHERE a.id = cur.access_token_id;
    -- Consumption by this same transaction is expected; revocation or expiry is not.
    IF tok.revoked_at IS NOT NULL OR tok.expires_at <= clock_timestamp()
       OR cur.expires_at <= clock_timestamp()
       OR (tok.consumed_at IS NOT NULL AND NOT coalesce(tok_written_now, false)) THEN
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

CREATE OR REPLACE FUNCTION docket_upload_finalize_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur upload_sessions%ROWTYPE;
  v document_versions%ROWTYPE;
  v_written_now boolean;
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
  SELECT docket_written_in_current_xact(dv.xmin) INTO v_written_now
    FROM document_versions dv WHERE dv.id = cur.finalized_version_id;
  IF v.storage_key IS DISTINCT FROM cur.final_storage_key OR v.matter_id IS DISTINCT FROM cur.matter_id
     OR NOT coalesce(v_written_now, false) THEN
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

CREATE OR REPLACE FUNCTION docket_upload_token_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur upload_sessions%ROWTYPE;
  tok access_tokens%ROWTYPE;
  tok_written_now boolean;
BEGIN
  SELECT * INTO cur FROM upload_sessions WHERE id = NEW.id;
  -- Rejection and expiry must always be possible, even after the link was revoked.
  IF cur.status NOT IN ('PENDING', 'VALIDATING', 'FINALIZED') THEN
    RETURN NULL;
  END IF;
  SELECT * INTO tok FROM access_tokens WHERE id = cur.access_token_id FOR SHARE;
  SELECT docket_written_in_current_xact(a.xmin) INTO tok_written_now
    FROM access_tokens a WHERE a.id = cur.access_token_id;
  IF tok.id IS NULL OR tok.revoked_at IS NOT NULL OR tok.expires_at <= clock_timestamp()
     OR (tok.consumed_at IS NOT NULL AND NOT coalesce(tok_written_now, false)) THEN
    RAISE EXCEPTION 'the upload link became invalid before commit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
