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
