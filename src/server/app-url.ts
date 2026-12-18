/**
 * Public base URL for links in emails (client upload/sign links, firm notices).
 * APP_URL wins; on Vercel, the project's production domain (or the deployment's own URL for
 * previews) is used when APP_URL is missing, so a client never receives a localhost link.
 */
export function appBaseUrl(env: Record<string, string | undefined> = process.env): string {
  const vercelHost =
    env.VERCEL_ENV === "production"
      ? env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL
      : env.VERCEL_URL;
  const base = env.APP_URL || (vercelHost ? `https://${vercelHost}` : "http://localhost:3000");
  return base.replace(/\/+$/, "");
}
