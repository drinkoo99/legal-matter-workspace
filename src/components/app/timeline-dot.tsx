import { activityTone } from "@/lib/activity-text";
import { cn } from "@/lib/utils";

/** Coloured dot of an activity timeline entry. */
export function TimelineDot({ type }: { type: string }) {
  const tone = activityTone(type);
  return (
    <span
      aria-hidden
      className={cn(
        "absolute top-1.5 left-0 size-2 rounded-full",
        tone === "attention" && "bg-status-warning",
        tone === "progress" && "bg-primary",
        tone === "neutral" && "bg-border-strong",
      )}
    />
  );
}
