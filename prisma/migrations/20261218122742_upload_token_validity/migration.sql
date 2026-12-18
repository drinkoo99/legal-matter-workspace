-- ============================================================================
-- M1 final fix: UPLOAD link validity enforced by the database (additive; earlier migrations untouched).
--
-- A client upload session may only be created, and claimed (PENDING -> VALIDATING), with a live
-- UPLOAD token: not revoked, not consumed, not expired. The token row is locked FOR SHARE so a
-- concurrent revocation waits for (or is seen by) the writer. At COMMIT the token is re-checked;
-- consumption is accepted only when written by the same transaction (the finalising transaction
-- consumes the link).
--
-- Actual lock order (corrects the header of 20261218114423_integrity_hardening):
--   * Statements that UPDATE upload_sessions lock the session row first (PostgreSQL locks the row
--     before BEFORE UPDATE triggers run), then the document request (upload_sessions_guard), then
--     the token (upload_sessions_token_guard; triggers fire in name order): session -> request -> token.
--   * INSERTs into upload_sessions: request -> token.
--   * Signing: signature request row -> token.
--   * Services that update a document request before its session (e.g. finalisation) take
--     request -> session. A concurrent claim/cleanup on the same session can therefore deadlock;
--     PostgreSQL detects it and aborts one transaction (no integrity impact). Services should retry.
-- ============================================================================

CREATE FUNCTION docket_require_live_upload_token(token_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  tok access_tokens%ROWTYPE;
BEGIN
  SELECT * INTO tok FROM access_tokens WHERE id = token_id FOR SHARE;
  IF tok.id IS NULL OR tok.purpose <> 'UPLOAD' OR tok.revoked_at IS NOT NULL
     OR tok.consumed_at IS NOT NULL OR tok.expires_at <= clock_timestamp() THEN
    RAISE EXCEPTION 'the upload link is revoked, used or expired' USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- Statement-time check on INSERT and on PENDING -> VALIDATING.
CREATE FUNCTION docket_upload_token_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NOT (OLD.status = 'PENDING' AND NEW.status = 'VALIDATING') THEN
    RETURN NEW;
  END IF;
  PERFORM docket_require_live_upload_token(NEW.access_token_id);
  RETURN NEW;
END $$;

CREATE TRIGGER upload_sessions_token_guard
  BEFORE INSERT OR UPDATE OF status ON upload_sessions
  FOR EACH ROW WHEN (NEW.purpose = 'CLIENT_REQUEST')
  EXECUTE FUNCTION docket_upload_token_guard();

-- Commit-time re-check for sessions created, claimed or finalised in this transaction.
CREATE FUNCTION docket_upload_token_commit_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur upload_sessions%ROWTYPE;
  tok access_tokens%ROWTYPE;
BEGIN
  SELECT * INTO cur FROM upload_sessions WHERE id = NEW.id;
  -- Rejection and expiry must always be possible, even after the link was revoked.
  IF cur.status NOT IN ('PENDING', 'VALIDATING', 'FINALIZED') THEN
    RETURN NULL;
  END IF;
  SELECT * INTO tok FROM access_tokens WHERE id = cur.access_token_id FOR SHARE;
  IF tok.id IS NULL OR tok.revoked_at IS NOT NULL OR tok.expires_at <= clock_timestamp()
     OR (tok.consumed_at IS NOT NULL AND NOT docket_written_in_current_xact(tok.xmin)) THEN
    RAISE EXCEPTION 'the upload link became invalid before commit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER upload_sessions_token_commit_check
  AFTER INSERT OR UPDATE OF status ON upload_sessions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.purpose = 'CLIENT_REQUEST')
  EXECUTE FUNCTION docket_upload_token_commit_check();
