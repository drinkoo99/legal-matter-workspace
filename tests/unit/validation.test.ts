import { describe, expect, it } from "vitest";
import {
  clientSchema,
  loginSchema,
  matterCreateSchema,
  matterListQuerySchema,
  matterUpdateSchema,
  noteSchema,
  taskCreateSchema,
  taskUpdateSchema,
} from "@/lib/validation";

const client = {
  name: "Northstar Properties Ltd.",
  contactName: "Alistair Finch",
  contactTitle: "",
  email: "a.finch@northstar.example",
  phone: "+44 (20) 7946-0821",
  address: "",
};

const matter = {
  clientId: "7d1c7a64-8a0a-4f0e-9f5e-2b6f3c1d9a10",
  title: "Commercial Lease Agreement",
  description: "",
  practiceArea: "Commercial Real Estate",
  status: "OPEN",
  priority: "HIGH",
  openedOn: "2026-11-04",
  keyDates: [{ label: "Completion deadline", date: "2026-12-22", isDeadline: true }],
};

const issuePaths = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  (result.error?.issues ?? []).map((i) => i.path.join(".")).sort();

describe("loginSchema", () => {
  it("trims the email and requires both fields", () => {
    expect(loginSchema.parse({ email: "  e@valehart.example ", password: "x" }).email).toBe(
      "e@valehart.example",
    );
    expect(issuePaths(loginSchema.safeParse({ email: "nope", password: "" }))).toEqual([
      "email",
      "password",
    ]);
  });

  it("does not trim the password (spaces can be part of it)", () => {
    expect(loginSchema.parse({ email: "e@x.example", password: " pass " }).password).toBe(" pass ");
  });
});

describe("clientSchema", () => {
  it("accepts a valid client with empty optional fields", () => {
    expect(clientSchema.parse(client)).toMatchObject({ contactTitle: "", address: "" });
  });

  it("rejects missing names, invalid email and phone, and over-long values", () => {
    const result = clientSchema.safeParse({
      ...client,
      name: "   ",
      contactName: "",
      email: "a.finch@",
      phone: "ext. 42",
      address: "x".repeat(501),
    });
    expect(issuePaths(result)).toEqual(["address", "contactName", "email", "name", "phone"]);
  });
});

describe("matter schemas", () => {
  it("accepts a valid matter", () => {
    expect(matterCreateSchema.safeParse(matter).success).toBe(true);
  });

  it("rejects unknown statuses, impossible dates and bad key dates", () => {
    const result = matterCreateSchema.safeParse({
      ...matter,
      clientId: "123",
      status: "DONE",
      priority: "SOMETIMES",
      openedOn: "2026-02-30",
      keyDates: [{ label: "", date: "2026-13-01", isDeadline: "yes" }],
    });
    expect(issuePaths(result)).toEqual([
      "clientId",
      "keyDates.0.date",
      "keyDates.0.isDeadline",
      "keyDates.0.label",
      "openedOn",
      "priority",
      "status",
    ]);
  });

  it("limits the number of key dates", () => {
    const keyDates = Array.from({ length: 21 }, () => matter.keyDates[0]);
    expect(issuePaths(matterCreateSchema.safeParse({ ...matter, keyDates }))).toEqual(["keyDates"]);
  });

  it("does not let an update carry a client", () => {
    const parsed = matterUpdateSchema.parse(matter);
    expect("clientId" in parsed).toBe(false);
  });

  it("parses list queries with defaults and rejects unknown filters", () => {
    expect(matterListQuerySchema.parse({})).toMatchObject({
      q: "",
      archived: "false",
      sort: "updated",
      page: 1,
      pageSize: 20,
    });
    expect(matterListQuerySchema.parse({ page: "3", pageSize: "50" })).toMatchObject({
      page: 3,
      pageSize: 50,
    });
    expect(matterListQuerySchema.safeParse({ status: "WON" }).success).toBe(false);
    expect(matterListQuerySchema.safeParse({ sort: "password" }).success).toBe(false);
    expect(matterListQuerySchema.safeParse({ pageSize: "500" }).success).toBe(false);
  });
});

describe("task and note schemas", () => {
  it("accepts an empty due date and rejects a malformed one", () => {
    expect(taskCreateSchema.safeParse({ title: "Draft", dueOn: "" }).success).toBe(true);
    expect(issuePaths(taskCreateSchema.safeParse({ title: "Draft", dueOn: "22/12/2026" }))).toEqual(
      ["dueOn"],
    );
  });

  it("requires at least one change in a task update", () => {
    expect(taskUpdateSchema.safeParse({}).success).toBe(false);
    expect(taskUpdateSchema.safeParse({ completed: true }).success).toBe(true);
  });

  it("trims notes and rejects blank ones", () => {
    expect(noteSchema.parse({ body: "  Call landlord  " }).body).toBe("Call landlord");
    expect(noteSchema.safeParse({ body: "   " }).success).toBe(false);
  });
});
