import { APP_TIME_ZONE } from "./format";

/** Calendar days are exchanged as "YYYY-MM-DD" strings (PostgreSQL DATE columns). */
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

const dayInZone = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Today's calendar day in the firm's time zone (Pristina), e.g. "2026-12-18". */
export function todayIso(now: Date = new Date()): string {
  return dayInZone.format(now);
}

/** Whether a "YYYY-MM-DD" string is a real calendar day (rejects 2026-02-30). */
export function isValidIsoDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Adds whole days to a calendar day. */
export function addDays(isoDay: string, days: number): string {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
