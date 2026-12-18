import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime } from "@/lib/format";

describe("formatDate", () => {
  it("formats a UTC timestamp as a day in Pristina local time", () => {
    expect(formatDate("2026-12-16T08:20:00Z")).toBe("16 Dec 2026");
  });

  it("uses the firm's time zone when the UTC day differs", () => {
    // 23:30 UTC on 16 Dec is 00:30 on 17 Dec in Pristina (UTC+1 in winter).
    expect(formatDate("2026-12-16T23:30:00Z")).toBe("17 Dec 2026");
  });

  it("rejects invalid dates", () => {
    expect(() => formatDate("not a date")).toThrow(RangeError);
  });
});

describe("formatDateTime", () => {
  it("formats winter time (UTC+1) with a 24-hour clock", () => {
    expect(formatDateTime("2026-12-16T08:20:00Z")).toBe("16 Dec 2026, 09:20");
  });

  it("formats summer time (UTC+2)", () => {
    expect(formatDateTime("2026-07-01T10:05:00Z")).toBe("01 Jul 2026, 12:05");
  });
});
