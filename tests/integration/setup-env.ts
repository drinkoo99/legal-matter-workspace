import { testDatabaseUrl } from "./test-database";

// Application modules (src/server/db.ts) read DATABASE_URL when first imported. Point them at the
// guarded *_test database before any test file loads them.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.APP_URL = "http://localhost:3000";
