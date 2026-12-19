import { MATTER_STATUS_LABEL, type MatterStatus } from "./domain";

type Activity = {
  type: string;
  actorLabel: string;
  metadata: Record<string, unknown>;
  task: { title: string } | null;
};

const FIELD_LABEL: Record<string, string> = {
  title: "title",
  description: "overview",
  practiceArea: "practice area",
  status: "status",
  priority: "priority",
  openedOn: "opened date",
  keyDates: "key dates",
  dueOn: "due date",
};

const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

function listChanges(metadata: Record<string, unknown>): string {
  const changes = Array.isArray(metadata.changes) ? (metadata.changes as string[]) : [];
  const labels = changes.map((c) => FIELD_LABEL[c] ?? c);
  if (labels.length === 0) return "";
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
}

/** One-line, human description of an activity event for timelines. */
export function describeActivity(event: Activity): string {
  const who = event.actorLabel;
  const taskTitle = event.task?.title ?? str(event.metadata.title) ?? "a task";
  switch (event.type) {
    case "MATTER_CREATED":
      return `Matter opened by ${who}`;
    case "MATTER_UPDATED": {
      if (event.metadata.restored) return `Matter restored by ${who}`;
      const status = event.metadata.status as { to?: MatterStatus } | undefined;
      if (status?.to && listChanges(event.metadata) === "status") {
        return `${who} set the status to ${MATTER_STATUS_LABEL[status.to] ?? status.to}`;
      }
      const changed = listChanges(event.metadata);
      return changed ? `${who} updated the ${changed}` : `Matter updated by ${who}`;
    }
    case "MATTER_ARCHIVED":
      return `Matter archived by ${who}`;
    case "TASK_CREATED":
      return `${who} added task “${taskTitle}”`;
    case "TASK_UPDATED":
      return `${who} edited task “${taskTitle}”`;
    case "TASK_COMPLETED":
      return `${who} completed “${taskTitle}”`;
    case "TASK_REOPENED":
      return `${who} reopened “${taskTitle}”`;
    case "NOTE_ADDED":
      return `${who} added an internal note`;
    case "NOTE_UPDATED":
      return `${who} edited an internal note`;
    case "REQUEST_CREATED":
      return `${who} requested “${str(event.metadata.title) ?? "a document"}”`;
    case "REQUEST_SUBMITTED":
      return `${who} submitted “${str(event.metadata.title) ?? "a document"}”`;
    case "REQUEST_VALIDATION_FAILED":
      return `${who}'s upload for “${str(event.metadata.title) ?? "a request"}” was rejected`;
    case "REQUEST_READY_FOR_REVIEW":
      return `“${str(event.metadata.title) ?? "A document"}” from ${who} is ready for review`;
    case "REQUEST_ACCEPTED":
      return `${who} accepted “${str(event.metadata.title) ?? "a document"}”`;
    case "REQUEST_CHANGES_REQUESTED":
      return `Changes requested: ${str(event.metadata.title) ?? "a document"}`;
    case "REQUEST_CANCELLED":
      return `${who} cancelled the request for “${str(event.metadata.title) ?? "a document"}”`;
    case "REQUEST_REMINDER_SENT":
      return `${who} sent a reminder for “${str(event.metadata.title) ?? "a document"}”`;
    case "LINK_REISSUED":
      return `${who} sent a new link for “${str(event.metadata.title) ?? "a request"}”`;
    case "SIGNATURE_SENT":
      return `${who} sent “${str(event.metadata.title) ?? "a document"}” to ${str(event.metadata.signer) ?? "the client"} for signature`;
    case "SIGNATURE_VIEWED":
      return `${who} viewed “${str(event.metadata.title) ?? "a document"}”`;
    case "SIGNATURE_STARTED":
      return `${who} started signing “${str(event.metadata.title) ?? "a document"}”`;
    case "SIGNATURE_SIGNED":
      return `${who} signed “${str(event.metadata.title) ?? "a document"}”`;
    case "SIGNATURE_REVOKED":
      return `${who} revoked the signature request for “${str(event.metadata.title) ?? "a document"}”`;
    case "SIGNATURE_REMINDER_SENT":
      return `${who} sent a signing reminder for “${str(event.metadata.title) ?? "a document"}”`;
    case "DOCUMENT_UPLOADED":
      return `${who} uploaded “${str(event.metadata.title) ?? "a document"}”`;
    case "DOCUMENT_ARCHIVED":
      return `${who} archived “${str(event.metadata.title) ?? "a document"}”`;
    case "DOCUMENT_UPDATED":
      if (event.metadata.restored) {
        return `${who} restored “${str(event.metadata.title) ?? "a document"}”`;
      }
      return str(event.metadata.previousTitle) &&
        event.metadata.previousTitle !== event.metadata.title
        ? `${who} renamed “${str(event.metadata.previousTitle)}” to “${str(event.metadata.title)}”`
        : `${who} updated the details of “${str(event.metadata.title) ?? "a document"}”`;
    case "DOCUMENT_VERSION_ADDED":
      return `${who} uploaded version ${String(event.metadata.versionNumber ?? "")} of “${
        str(event.metadata.title) ?? "a document"
      }”`;
    default:
      return `${event.type.toLowerCase().replaceAll("_", " ")} · ${who}`;
  }
}

/** Timeline dot tone: amber for attention, teal for progress, slate otherwise. */
export function activityTone(type: string): "attention" | "progress" | "neutral" {
  if (
    type === "TASK_COMPLETED" ||
    type === "MATTER_CREATED" ||
    type.startsWith("DOCUMENT_") ||
    type === "SIGNATURE_SIGNED" ||
    type === "REQUEST_ACCEPTED"
  )
    return "progress";
  if (
    type === "MATTER_ARCHIVED" ||
    type === "TASK_REOPENED" ||
    type === "REQUEST_READY_FOR_REVIEW" ||
    type === "REQUEST_CHANGES_REQUESTED" ||
    type === "REQUEST_VALIDATION_FAILED"
  )
    return "attention";
  return "neutral";
}
