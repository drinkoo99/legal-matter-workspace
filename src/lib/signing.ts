import { z } from "zod";

/**
 * Signature field placement, shared by the browser (placement overlay) and the server (stamping).
 * Coordinates are fractions of the page's visible area (its crop box) with the origin at the
 * TOP-LEFT, the same convention the database CHECK constraint enforces (0 ≤ x, x + width ≤ 1).
 */
export type SignatureField = { page: number; x: number; y: number; width: number; height: number };

export const MIN_FIELD = { width: 0.08, height: 0.03 };
export const DEFAULT_FIELD = { width: 0.3, height: 0.08 };

export const signatureFieldSchema = z
  .object({
    page: z.number().int().min(1, "Choose a page"),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(MIN_FIELD.width, "The signature field is too narrow").max(1),
    height: z.number().min(MIN_FIELD.height, "The signature field is too short").max(1),
  })
  .refine((f) => f.x + f.width <= 1 + 1e-9 && f.y + f.height <= 1 + 1e-9, {
    message: "The signature field must lie inside the page",
  });

/** Keeps a field inside the page (used while dragging). */
export function clampField(field: SignatureField): SignatureField {
  const width = Math.min(Math.max(field.width, MIN_FIELD.width), 1);
  const height = Math.min(Math.max(field.height, MIN_FIELD.height), 1);
  return {
    page: field.page,
    width,
    height,
    x: Math.min(Math.max(field.x, 0), 1 - width),
    y: Math.min(Math.max(field.y, 0), 1 - height),
  };
}

/** The consent the signer must accept; stored verbatim with the signature. */
export const CONSENT_TEXT =
  "I agree that my electronic signature is the legal equivalent of my handwritten signature on this document, and I consent to sign it electronically.";

export const MAX_SIGNATURE_BYTES = 200 * 1024;

/** A signature submitted by a signer: the full name, how it was made, and a PNG image. */
export const signatureInputSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Enter your full name")
    .max(120, "Name must be at most 120 characters"),
  method: z.enum(["TYPED", "DRAWN"]),
  /** data:image/png;base64,… */
  image: z
    .string()
    .max(Math.ceil((MAX_SIGNATURE_BYTES * 4) / 3) + 64, "The signature image is too large")
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, "The signature must be a PNG image"),
  consent: z.literal(true, "You must agree before signing"),
});
export type SignatureInput = z.infer<typeof signatureInputSchema>;

export const signatureRequestSchema = z.object({
  documentId: z.uuid(),
  versionId: z.uuid(),
  field: signatureFieldSchema,
  message: z.string().trim().max(1000, "Message must be at most 1000 characters").optional(),
});

export const adminSignSchema = z.object({
  documentId: z.uuid(),
  versionId: z.uuid(),
  field: signatureFieldSchema,
  signature: signatureInputSchema,
});
