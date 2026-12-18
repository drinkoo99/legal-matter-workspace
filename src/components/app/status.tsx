import { Flag } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  MATTER_PRIORITY_LABEL,
  MATTER_STATUS_LABEL,
  type MatterPriority,
  type MatterStatus,
} from "@/lib/domain";

/** Matter status: outlined label with a dot (green = open, amber = on hold); closed is muted. */
export function MatterStatusBadge({ status }: { status: MatterStatus }) {
  if (status === "CLOSED") {
    return (
      <span className="inline-flex h-5 items-center rounded-sm bg-status-neutral-soft px-2 text-label font-medium text-status-neutral">
        Closed
      </span>
    );
  }
  return (
    <span className="inline-flex h-5 items-center gap-1.5 rounded-sm border whitespace-nowrap border-border bg-card px-2 text-label font-medium text-foreground">
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          status === "OPEN" ? "bg-status-success" : "bg-status-warning",
        )}
      />
      {MATTER_STATUS_LABEL[status]}
    </span>
  );
}

/** Priority: a flag and a word. Amber marks High (needs attention), red marks Urgent. */
export function PriorityLabel({ priority }: { priority: MatterPriority }) {
  const tone =
    priority === "URGENT"
      ? "text-status-danger"
      : priority === "HIGH"
        ? "text-status-warning"
        : "text-muted-foreground";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-body-sm font-medium whitespace-nowrap",
        tone,
      )}
    >
      <Flag aria-hidden className="size-3.5" />
      {MATTER_PRIORITY_LABEL[priority]}
    </span>
  );
}

export function ArchivedBadge() {
  return (
    <span className="inline-flex h-5 items-center rounded-sm bg-status-neutral-soft px-2 text-label font-medium text-status-neutral">
      Archived
    </span>
  );
}
