// Timestamps are stored in UTC and displayed in Pristina (Kosovo) local time.
// The IANA database has no "Europe/Pristina" zone; Kosovo is covered by "Europe/Belgrade"
// (identical rules: CET/CEST), so that is the identifier Intl accepts.
export const APP_TIME_ZONE = "Europe/Belgrade";

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIME_ZONE,
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const timeFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: APP_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "16 Dec 2026" */
export function formatDate(value: Date | string): string {
  return dateFormatter.format(toDate(value));
}

/** "16 Dec 2026, 09:20" */
export function formatDateTime(value: Date | string): string {
  const date = toDate(value);
  return `${dateFormatter.format(date)}, ${timeFormatter.format(date)}`;
}

function toDate(value: Date | string): Date {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    throw new RangeError(`Invalid date: ${String(value)}`);
  }
  return date;
}

const dayFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

/**
 * "22 Dec 2026" for a calendar day stored as a DATE column ("2026-12-22"). A calendar day has no
 * time zone, so it is formatted as-is rather than converted to local time.
 */
export function formatDay(isoDay: string): string {
  return dayFormatter.format(new Date(`${isoDay}T00:00:00Z`));
}

/** "1.4 MB", "820 KB" */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
