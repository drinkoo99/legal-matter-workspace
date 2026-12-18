import { describe, expect, it } from "vitest";
import { appBaseUrl } from "@/server/app-url";

describe("appBaseUrl", () => {
  it("prefers APP_URL and strips trailing slashes", () => {
    expect(
      appBaseUrl({
        APP_URL: "https://docket.example/",
        VERCEL_ENV: "production",
        VERCEL_URL: "x.vercel.app",
      }),
    ).toBe("https://docket.example");
  });
  it("falls back to the Vercel production domain, never localhost, in production", () => {
    expect(
      appBaseUrl({
        VERCEL_ENV: "production",
        VERCEL_PROJECT_PRODUCTION_URL: "app.vercel.app",
        VERCEL_URL: "app-abc.vercel.app",
      }),
    ).toBe("https://app.vercel.app");
  });
  it("uses the deployment URL for previews and localhost outside Vercel", () => {
    expect(
      appBaseUrl({
        VERCEL_ENV: "preview",
        VERCEL_PROJECT_PRODUCTION_URL: "app.vercel.app",
        VERCEL_URL: "app-abc.vercel.app",
      }),
    ).toBe("https://app-abc.vercel.app");
    expect(appBaseUrl({})).toBe("http://localhost:3000");
  });
});
