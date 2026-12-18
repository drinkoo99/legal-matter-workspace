import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Local development reads .env.local. When the environment already provides DATABASE_URL (CI,
// Vercel, or `node --env-file=.env.supabase …` in the db:supabase:* scripts), .env.local is not
// loaded at all, so local Docker values can never be mixed into a hosted-database command.
if (!process.env.DATABASE_URL) config({ path: ".env.local", quiet: true });

const runtimeUrl = process.env.DATABASE_URL;
const directUrl = process.env.DIRECT_URL;

/** Supabase's transaction pooler (port 6543): fine for the app, unusable for migrations. */
function isTransactionPooler(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return new URL(url).port === "6543";
  } catch {
    return false;
  }
}

// Prisma commands that open a database connection. `prisma generate` (run on every install,
// including the Vercel build) only reads the schema and needs no database at all.
const DATABASE_COMMANDS = new Set(["migrate", "db", "studio"]);
const command = process.argv.slice(2).find((arg) => !arg.startsWith("-"));
const usesDatabase = command !== undefined && DATABASE_COMMANDS.has(command);

// Migrations need a session-capable connection: DIRECT_URL (Supabase session pooler, port 5432,
// or the direct host). Locally both URLs point to the same Docker database. The transaction
// pooler is never used as a fallback: such commands stop with a clear error instead.
if (usesDatabase && !directUrl && isTransactionPooler(runtimeUrl)) {
  throw new Error(
    "DIRECT_URL must be set to the Supabase session pooler (port 5432): migrations cannot run through the transaction pooler (port 6543).",
  );
}
const migrationUrl = directUrl || (isTransactionPooler(runtimeUrl) ? undefined : runtimeUrl);

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: migrationUrl ? { url: migrationUrl } : undefined,
});
