// Domain vocabulary shared by the server and the browser (mirrors the PostgreSQL enums).

export const MATTER_STATUSES = ["OPEN", "ON_HOLD", "CLOSED"] as const;
export type MatterStatus = (typeof MATTER_STATUSES)[number];
export const MATTER_STATUS_LABEL: Record<MatterStatus, string> = {
  OPEN: "Open",
  ON_HOLD: "On hold",
  CLOSED: "Closed",
};

export const MATTER_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type MatterPriority = (typeof MATTER_PRIORITIES)[number];
export const MATTER_PRIORITY_LABEL: Record<MatterPriority, string> = {
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};

/** Suggested practice areas; the field is free text so a firm can add its own. */
export const PRACTICE_AREAS = [
  "Commercial Real Estate",
  "Corporate",
  "Commercial Contracts",
  "Employment",
  "Intellectual Property",
  "Litigation",
  "Private Client",
] as const;

export const TASK_FILTERS = ["open", "overdue", "completed", "all"] as const;
export type TaskFilter = (typeof TASK_FILTERS)[number];

export const MATTER_SORTS = [
  "updated",
  "reference",
  "title",
  "client",
  "priority",
  "opened",
] as const;
export type MatterSort = (typeof MATTER_SORTS)[number];

export const CLIENT_SORTS = ["name", "updated", "created"] as const;
export type ClientSort = (typeof CLIENT_SORTS)[number];

export const DOCUMENT_CATEGORIES = [
  "LEASE",
  "CORPORATE",
  "DUE_DILIGENCE",
  "ENGAGEMENT",
  "CORRESPONDENCE",
  "OTHER",
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
export const DOCUMENT_CATEGORY_LABEL: Record<DocumentCategory, string> = {
  LEASE: "Lease",
  CORPORATE: "Corporate",
  DUE_DILIGENCE: "Due diligence",
  ENGAGEMENT: "Engagement",
  CORRESPONDENCE: "Correspondence",
  OTHER: "Other",
};

/** Default upload limit; the server's limit (MAX_UPLOAD_MB) is authoritative. */
export const DEFAULT_MAX_UPLOAD_MB = 25;
