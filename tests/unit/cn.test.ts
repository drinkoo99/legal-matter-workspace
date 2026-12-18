import { describe, expect, it } from "vitest";
import { cn } from "@/lib/utils";

describe("cn", () => {
  it("keeps a Docket font-size token when a text colour follows it", () => {
    expect(cn("text-body-sm font-medium", "text-status-warning")).toBe(
      "text-body-sm font-medium text-status-warning",
    );
    expect(cn("font-heading text-headline", "text-primary-foreground")).toBe(
      "font-heading text-headline text-primary-foreground",
    );
  });

  it("still lets a later size or colour win", () => {
    expect(cn("text-label", "text-body-sm")).toBe("text-body-sm");
    expect(cn("text-muted-foreground", "text-foreground")).toBe("text-foreground");
    expect(cn("h-9", "h-8")).toBe("h-8");
  });
});
