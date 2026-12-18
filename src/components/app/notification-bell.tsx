"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { type NotificationItem, type NotificationList, useNotifications } from "@/lib/queries";
import { cn } from "@/lib/utils";

export function useMarkRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { ids: string[] } | { all: true }) =>
      api<NotificationList>("/api/notifications/read", { method: "POST", body }),
    onSuccess: (data) => queryClient.setQueryData(["notifications"], data),
  });
}

/** Top-bar bell: unread count, the latest notifications, mark as read. */
export function NotificationBell() {
  const router = useRouter();
  const { data } = useNotifications();
  const markRead = useMarkRead();
  const unread = data?.unread ?? 0;
  const items = data?.items.slice(0, 6) ?? [];

  const open = (n: NotificationItem) => {
    if (!n.readAt) markRead.mutate({ ids: [n.id] });
    router.push(n.href);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="relative"
          aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        >
          <Bell />
          {unread > 0 && (
            <span
              aria-hidden
              className="absolute -top-0.5 -right-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-4 font-medium text-primary-foreground"
            >
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between font-normal">
          <span className="font-medium text-foreground">Notifications</span>
          {unread > 0 && (
            <button
              type="button"
              className="text-label text-primary hover:underline"
              onClick={(e) => {
                e.preventDefault();
                markRead.mutate({ all: true });
              }}
            >
              Mark all as read
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 ? (
          <p className="px-2 py-4 text-center text-body-sm text-muted-foreground">
            Nothing new. Client uploads and signatures appear here.
          </p>
        ) : (
          items.map((n) => (
            <DropdownMenuItem
              key={n.id}
              onSelect={() => open(n)}
              className="items-start gap-2 py-2"
            >
              <span
                aria-hidden
                className={cn(
                  "mt-1.5 size-2 shrink-0 rounded-full",
                  n.readAt ? "bg-transparent" : "bg-primary",
                )}
              />
              <span className="min-w-0">
                <span className={cn("block text-body-sm", !n.readAt && "font-medium")}>
                  {n.title}
                </span>
                <span className="block font-mono text-label text-muted-foreground">
                  {formatDateTime(n.createdAt)}
                  {!n.readAt && <span className="sr-only"> (unread)</span>}
                </span>
              </span>
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/notifications" className="justify-center text-body-sm text-primary">
            View all notifications
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
