import { POST as createClientRoute } from "@/app/api/clients/route";
import { POST as createMatterRoute } from "@/app/api/matters/route";
import { todayIso } from "@/lib/dates";
import { call } from "./api";

export const clientInput = (fields: Record<string, unknown> = {}) => ({
  name: "Northstar Properties Ltd.",
  contactName: "Alistair Finch",
  contactTitle: "General Counsel",
  email: "a.finch@northstar.example",
  phone: "+44 20 7946 0821",
  address: "42 Bishopsgate, London EC2N 4AH",
  ...fields,
});

export const matterInput = (clientId: string, fields: Record<string, unknown> = {}) => ({
  clientId,
  title: "Commercial Lease Agreement",
  description: "Ten-year head lease.",
  practiceArea: "Commercial Real Estate",
  status: "OPEN",
  priority: "HIGH",
  openedOn: todayIso(),
  keyDates: [],
  ...fields,
});

export async function apiCreateClient(cookie: string, fields: Record<string, unknown> = {}) {
  const result = await call(createClientRoute, "POST", "/api/clients", {
    cookie,
    body: clientInput(fields),
  });
  if (result.status !== 201) throw new Error(`client not created: ${JSON.stringify(result.body)}`);
  return result.body as { id: string; name: string };
}

export async function apiCreateMatter(
  cookie: string,
  clientId: string,
  fields: Record<string, unknown> = {},
) {
  const result = await call(createMatterRoute, "POST", "/api/matters", {
    cookie,
    body: matterInput(clientId, fields),
  });
  if (result.status !== 201) throw new Error(`matter not created: ${JSON.stringify(result.body)}`);
  return result.body as { id: string; reference: string; title: string };
}

/** Uploads a PDF through the real M3 routes and returns the document with its current version. */
export async function apiUploadDocument(
  cookie: string,
  matterId: string,
  bytes: Uint8Array,
  title = "Lease",
) {
  const { POST: uploadRoute } = await import("@/app/api/matters/[id]/documents/uploads/route");
  const { POST: finalizeRoute } =
    await import("@/app/api/matters/[id]/documents/uploads/[uploadId]/finalize/route");
  const { PUT: localPut } = await import("@/app/api/storage/local/route");
  const { ORIGIN } = await import("./api");
  const ticket = await call(uploadRoute, "POST", "/x", {
    cookie,
    params: { id: matterId },
    body: { fileName: `${title}.pdf`, sizeBytes: bytes.length, contentType: "application/pdf" },
  });
  await localPut(
    new Request(`${ORIGIN}${ticket.body.uploadUrl}`, { method: "PUT", body: Buffer.from(bytes) }),
  );
  const done = await call(finalizeRoute, "POST", "/x", {
    cookie,
    params: { id: matterId, uploadId: ticket.body.uploadId },
    body: { title, category: "LEASE" },
  });
  if (done.status !== 200) throw new Error(`upload failed: ${JSON.stringify(done.body)}`);
  return done.body as { id: string; current: { id: string; sha256: string } };
}
