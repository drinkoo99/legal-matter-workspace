import { maxUploadBytes } from "@/server/services/documents";
import { getStorage } from "@/server/storage";
import { verifyGrant } from "@/server/storage/local-token";

// Local storage driver only: the equivalent of Supabase's signed object URLs. The signed token
// is the capability (one object, one operation, short expiry), exactly like a signed URL.

const deny = (status: number, message: string) =>
  Response.json(
    { error: { message, code: "storage" } },
    { status, headers: { "Cache-Control": "no-store" } },
  );

function grantFor(request: Request, op: "put" | "get") {
  if (getStorage().driver !== "local") return null;
  const token = new URL(request.url).searchParams.get("token") ?? "";
  const grant = verifyGrant(token);
  return grant && grant.op === op ? grant : null;
}

export async function PUT(request: Request) {
  const grant = grantFor(request, "put");
  if (!grant) return deny(403, "This upload link is invalid or has expired.");
  const body = new Uint8Array(await request.arrayBuffer());
  // Generous transport cap; the real limit is enforced when the upload is finalised.
  if (body.length === 0 || body.length > maxUploadBytes() + 1024 * 1024) {
    return deny(413, "The file is too large.");
  }
  try {
    await getStorage().write(grant.key, body);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      return deny(409, "This upload link has already been used.");
    }
    throw error;
  }
  return new Response(null, { status: 200 });
}

export async function GET(request: Request) {
  const grant = grantFor(request, "get");
  if (!grant) return deny(403, "This link is invalid or has expired.");
  const bytes = await getStorage().read(grant.key);
  if (!bytes) return deny(404, "File not found.");
  const name = (grant.name ?? "document.pdf").replace(/[^\w.\- ()]/g, "_");
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${grant.name ? "attachment" : "inline"}; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
