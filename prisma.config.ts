import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Local development reads .env.local. When the environment already provides DATABASE_URL (CI,
// Vercel, or `node --env-file=.env.supabase …` in the db:supabase:* scripts), .env.local is not
// loaded at all, so local Docker values can never be mixed into a hosted-database command.
if (!process.env.DATABASE_URL) config({ path: ".env.local", quiet: true });

// Migrations need a session-capable connection: DIRECT_URL (Supabase session pooler or direct
// host). Locally both URLs are the same Docker database.
const runtimeUrl = process.env.DATABASE_URL;
const directUrl = process.env.DIRECT_URL;

// A transaction pooler (Supabase port 6543) cannot run migrations (they rely on session state
// such as advisory locks), so refuse to fall back to it.
if (!directUrl && runtimeUrl && /:6543(\/|$)/.test(new URL(runtimeUrl).host + "/")) {
  throw new Error("DIRECT_URL must be set: migrations cannot run through the transaction pooler");
}
const migrationUrl = directUrl || runtimeUrl;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: migrationUrl ? { url: migrationUrl } : undefined,
});
