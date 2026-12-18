import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

/** URL of the dedicated integration-test database. Refuses anything that is not a *_test database. */
export function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error("TEST_DATABASE_URL is not set (see .env.example)");
  }
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run integration tests against "${name}": the name must end in _test`,
    );
  }
  return url;
}
