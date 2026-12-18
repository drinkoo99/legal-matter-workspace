"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ListChecks, Loader2, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { SectionHeading } from "@/components/app/page-header";
import { ErrorState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api-client";
import { TASK_FILTERS, type TaskFilter } from "@/lib/domain";
import { formatDate, formatDay } from "@/lib/format";
import { type MatterDetail, type TaskItem, useTasks } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { type TaskCreateInput, taskCreateSchema } from "@/lib/validation";

const FILTER_LABEL: Record<TaskFilter, string> = {
  open: "Open",
  overdue: "Overdue",
  completed: "Done",
  all: "All",
};

function useInvalidateMatter(matterId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["matters", matterId] }),
      queryClient.invalidateQueries({ queryKey: ["matters", "list"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
}

export function TasksPanel({ matter }: { matter: MatterDetail }) {
  const archived = Boolean(matter.archivedAt);
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [adding, setAdding] = useState(false);
  const { data, isLoading, isError, error, refetch } = useTasks(matter.id, filter);
  const counts = matter.taskCounts;

  return (
    <section aria-labelledby="tasks-heading">
      <SectionHeading
        id="tasks-heading"
        title="Tasks"
        meta={`${counts.open} open · ${counts.completed} done`}
        action={
          !archived && !adding ? (
            <Button
              variant="link"
              size="sm"
              className="h-auto px-0"
              onClick={() => setAdding(true)}
            >
              <Plus /> Add task
            </Button>
          ) : undefined
        }
      />

      <div
        role="group"
        aria-label="Show tasks"
        className="mb-3 flex gap-1 rounded-md bg-muted p-0.5"
      >
        {TASK_FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={cn(
              "flex-1 rounded-sm px-2 py-1 text-label font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
              filter === f
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {FILTER_LABEL[f]}
            {f === "overdue" && counts.overdue > 0 && (
              <span className="ml-1 text-status-warning">{counts.overdue}</span>
            )}
          </button>
        ))}
      </div>

      {adding && <TaskForm matterId={matter.id} onDone={() => setAdding(false)} />}

      {isError ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : isLoading || !data ? (
        <div className="space-y-3" aria-busy="true">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : data.items.length === 0 ? (
        <p className="flex items-center gap-2 border-t border-border py-4 text-body-sm text-muted-foreground">
          <ListChecks aria-hidden className="size-4" />
          {filter === "all" ? "No tasks yet." : `No ${FILTER_LABEL[filter].toLowerCase()} tasks.`}
        </p>
      ) : (
        <ul className="divide-y divide-border border-y border-border">
          {data.items.map((task) => (
            <TaskRow key={task.id} matterId={matter.id} task={task} archived={archived} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TaskRow({
  matterId,
  task,
  archived,
}: {
  matterId: string;
  task: TaskItem;
  archived: boolean;
}) {
  const invalidate = useInvalidateMatter(matterId);
  const [editing, setEditing] = useState(false);
  const toggle = useMutation({
    mutationFn: (completed: boolean) =>
      api<TaskItem>(`/api/matters/${matterId}/tasks/${task.id}`, {
        method: "PATCH",
        body: { completed },
      }),
    onSuccess: async (updated) => {
      await invalidate();
      toast.success(updated.completedAt ? "Task completed" : "Task reopened");
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (editing) {
    return (
      <li className="py-3">
        <TaskForm matterId={matterId} task={task} onDone={() => setEditing(false)} />
      </li>
    );
  }

  const done = Boolean(task.completedAt);
  return (
    <li className="group flex items-start gap-3 py-3">
      <Checkbox
        className="mt-0.5"
        checked={done}
        disabled={archived || toggle.isPending}
        onCheckedChange={(checked) => toggle.mutate(checked === true)}
        aria-label={done ? `Reopen “${task.title}”` : `Mark “${task.title}” complete`}
      />
      <div className="min-w-0 flex-1">
        <p className={cn("text-body-sm break-words", done && "text-muted-foreground line-through")}>
          {task.title}
        </p>
        <p
          className={cn(
            "text-label",
            task.overdue ? "font-medium text-status-warning" : "text-muted-foreground",
          )}
        >
          {done
            ? `Completed ${formatDate(task.completedAt!)}`
            : task.dueOn
              ? `Due ${formatDay(task.dueOn)}${task.overdue ? " · Overdue" : ""}`
              : "No due date"}
        </p>
      </div>
      {!archived && !done && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="opacity-100 sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100"
          aria-label={`Edit “${task.title}”`}
          onClick={() => setEditing(true)}
        >
          <Pencil />
        </Button>
      )}
    </li>
  );
}

function TaskForm({
  matterId,
  task,
  onDone,
}: {
  matterId: string;
  task?: TaskItem;
  onDone: () => void;
}) {
  const invalidate = useInvalidateMatter(matterId);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TaskCreateInput>({
    resolver: zodResolver(taskCreateSchema),
    defaultValues: { title: task?.title ?? "", dueOn: task?.dueOn ?? "" },
  });
  const save = useMutation({
    mutationFn: (values: TaskCreateInput) =>
      task
        ? api<TaskItem>(`/api/matters/${matterId}/tasks/${task.id}`, {
            method: "PATCH",
            body: values,
          })
        : api<TaskItem>(`/api/matters/${matterId}/tasks`, { method: "POST", body: values }),
    onSuccess: async () => {
      await invalidate();
      toast.success(task ? "Task updated" : "Task added");
      onDone();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <form
      onSubmit={handleSubmit((values) => save.mutate(values))}
      noValidate
      className="mb-3 space-y-2 rounded-md border border-border bg-card p-3"
      aria-label={task ? "Edit task" : "New task"}
    >
      <div>
        <Input
          autoFocus
          aria-label="Task"
          placeholder="What needs to be done?"
          aria-invalid={errors.title ? true : undefined}
          {...register("title")}
        />
        {errors.title && (
          <p className="mt-1 text-label text-status-danger">{errors.title.message}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-body-sm text-muted-foreground">
          Due
          <Input
            type="date"
            className="w-40"
            aria-invalid={errors.dueOn ? true : undefined}
            {...register("dueOn")}
          />
        </label>
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onDone}
            disabled={save.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={save.isPending}>
            {save.isPending && <Loader2 aria-hidden className="animate-spin" />}
            {task ? "Save" : "Add task"}
          </Button>
        </div>
      </div>
      {errors.dueOn && <p className="text-label text-status-danger">{errors.dueOn.message}</p>}
    </form>
  );
}
