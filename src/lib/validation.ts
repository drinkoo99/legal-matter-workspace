import { z } from "zod";
import { isValidIsoDay } from "./dates";
import {
  CLIENT_SORTS,
  DOCUMENT_CATEGORIES,
  MATTER_PRIORITIES,
  MATTER_SORTS,
  MATTER_STATUSES,
  TASK_FILTERS,
} from "./domain";

// Input schemas shared by the forms (React Hook Form) and the route handlers. Optional text
// fields accept "" from forms; services store an empty value as NULL.

const text = (label: string, max: number) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const optionalText = (label: string, max: number) =>
  z.string().trim().max(max, `${label} must be at most ${max} characters`);

export const isoDay = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .refine(isValidIsoDay, `${label} must be a valid date`);

const optionalIsoDay = (label: string) =>
  z.string().refine((v) => v === "" || isValidIsoDay(v), `${label} must be a valid date`);

export const uuidSchema = z.uuid("Invalid identifier");

// ───────── Authentication ─────────

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Enter your email address")
    .max(254, "Email address is too long")
    .pipe(z.email("Enter a valid email address")),
  password: z.string().min(1, "Enter your password").max(1024, "Password is too long"),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ───────── Clients ─────────

export const clientSchema = z.object({
  name: text("Client name", 200),
  contactName: text("Contact name", 200),
  contactTitle: optionalText("Contact title", 200),
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .max(254, "Email must be at most 254 characters")
    .pipe(z.email("Enter a valid email address")),
  phone: optionalText("Phone", 50).refine(
    (v) => /^[+()0-9 .-]*$/.test(v),
    "Phone may contain digits, spaces and + ( ) . - only",
  ),
  address: optionalText("Address", 500),
});
export type ClientInput = z.infer<typeof clientSchema>;

export const clientListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  archived: z.enum(["true", "false"]).optional().default("false"),
  sort: z.enum(CLIENT_SORTS).optional().default("name"),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(200).optional().default(20),
});
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;

// ───────── Matters ─────────

export const keyDateSchema = z.object({
  label: text("Label", 120),
  date: isoDay("Date"),
  isDeadline: z.boolean(),
});
export type KeyDateInput = z.infer<typeof keyDateSchema>;

const matterFields = {
  title: text("Matter title", 200),
  description: optionalText("Description", 5000),
  practiceArea: text("Practice area", 100),
  status: z.enum(MATTER_STATUSES, "Choose a status"),
  priority: z.enum(MATTER_PRIORITIES, "Choose a priority"),
  openedOn: isoDay("Opened date"),
  keyDates: z.array(keyDateSchema).max(20, "At most 20 key dates"),
};

export const matterCreateSchema = z.object({
  clientId: z.uuid("Choose a client"),
  ...matterFields,
});
export type MatterCreateInput = z.infer<typeof matterCreateSchema>;

/** The client of a matter is fixed once it is opened (signature requests are bound to it). */
export const matterUpdateSchema = z.object(matterFields);
export type MatterUpdateInput = z.infer<typeof matterUpdateSchema>;

export const matterListQuerySchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  status: z.enum(MATTER_STATUSES).optional(),
  priority: z.enum(MATTER_PRIORITIES).optional(),
  practiceArea: z.string().trim().max(100).optional(),
  clientId: z.uuid().optional(),
  archived: z.enum(["true", "false"]).optional().default("false"),
  sort: z.enum(MATTER_SORTS).optional().default("updated"),
  dir: z.enum(["asc", "desc"]).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});
export type MatterListQuery = z.infer<typeof matterListQuerySchema>;

// ───────── Tasks ─────────

export const taskCreateSchema = z.object({
  title: text("Task", 300),
  dueOn: optionalIsoDay("Due date"),
});
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;

export const taskUpdateSchema = z
  .object({
    title: text("Task", 300).optional(),
    dueOn: optionalIsoDay("Due date").optional(),
    completed: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), "Nothing to update");
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;

export const taskListQuerySchema = z.object({
  filter: z.enum(TASK_FILTERS).optional().default("all"),
});

// ───────── Notes ─────────

export const noteSchema = z.object({
  body: text("Note", 5000),
});
export type NoteInput = z.infer<typeof noteSchema>;

// ───────── Search ─────────

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, "Type at least 2 characters").max(100),
});

// ───────── Documents ─────────

/** Request for a signed upload URL. The declared name, size and type are checked again later
 *  against the actual bytes; they are never trusted on their own. */
export const uploadRequestSchema = z.object({
  fileName: text("File name", 255).refine(
    (v) => v.toLowerCase().endsWith(".pdf"),
    "Only PDF files can be uploaded",
  ),
  sizeBytes: z.number().int().positive("The file is empty"),
  contentType: z.literal("application/pdf", "Only PDF files can be uploaded"),
  /** Present when uploading a new version of an existing document. */
  documentId: z.uuid().optional(),
});
export type UploadRequestInput = z.infer<typeof uploadRequestSchema>;

/** Title and category are required for a new document and ignored for a new version. */
export const uploadFinalizeSchema = z.object({
  title: z.string().trim().max(200, "Title must be at most 200 characters").optional(),
  category: z.enum(DOCUMENT_CATEGORIES, "Choose a category").optional(),
});
export type UploadFinalizeInput = z.infer<typeof uploadFinalizeSchema>;

export const documentUpdateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Title is required")
    .max(200, "Title must be at most 200 characters"),
  category: z.enum(DOCUMENT_CATEGORIES, "Choose a category"),
});
export type DocumentUpdateInput = z.infer<typeof documentUpdateSchema>;

export const documentListQuerySchema = z.object({
  archived: z.enum(["true", "false"]).optional().default("false"),
});

export const fileUrlQuerySchema = z.object({
  disposition: z.enum(["inline", "attachment"]).optional().default("inline"),
});

// ───────── Document requests ─────────

export const documentRequestSchema = z.object({
  title: text("Document", 200),
  instructions: optionalText("Instructions", 2000),
  dueOn: optionalIsoDay("Due date"),
  category: z.enum(DOCUMENT_CATEGORIES, "Choose a category"),
});
export type DocumentRequestInput = z.infer<typeof documentRequestSchema>;

export const reviewNoteSchema = z.object({
  note: text("Explanation", 2000),
});

export const requestActionSchema = z.enum(["accept", "changes", "cancel", "reissue", "remind"]);

/** A client's upload declaration (public link): same checks as a firm upload. */
export const clientUploadRequestSchema = uploadRequestSchema.omit({ documentId: true });

export const documentIndexQuerySchema = z.object({
  q: z.string().trim().max(100).optional().default(""),
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  origin: z.enum(["FIRM", "CLIENT"]).optional(),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).optional().default(20),
});
export type DocumentIndexQuery = z.infer<typeof documentIndexQuerySchema>;
