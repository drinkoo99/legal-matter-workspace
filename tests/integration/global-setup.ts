import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { testDatabaseUrl } from "./test-database";

// Apply all migrations to the test database once before the suite runs (non-destructive).
export default function setup() {
  const url = testDatabaseUrl();
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  execFileSync(process.execPath, [prismaCli, "migrate", "deploy"], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url },
  });
}
