import { tmpdir } from "node:os";
import path from "node:path";
import { testDatabaseUrl } from "./test-database";

// Application modules (src/server/db.ts) read DATABASE_URL when first used. Point them at the
// guarded *_test database before any test file loads them.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.APP_URL = "http://localhost:3000";

// Documents are stored by the local driver in a throwaway folder (no Supabase credentials).
process.env.STORAGE_DRIVER = "local";
process.env.STORAGE_LOCAL_DIR = path.join(tmpdir(), `docket-test-storage-${process.pid}`);
process.env.MAX_UPLOAD_MB = "2";

// Emails stay in the outbox until a test runs the processor itself.
process.env.EMAIL_DELIVERY = "manual";
process.env.EMAIL_PROVIDER = "console";
