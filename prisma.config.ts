import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Local development reads .env.local; CI and production provide real environment variables.
config({ path: ".env.local", quiet: true });

// Migrations need a direct (non-pooled) connection. Locally both URLs are the same database.
const migrationUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: migrationUrl ? { url: migrationUrl } : undefined,
});
