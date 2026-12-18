"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { TaskFilter } from "@/lib/domain";
import type { ActivityItem } from "@/server/services/activity";
import type { ClientDetail, ClientSummary } from "@/server/services/clients";
import type { DashboardData } from "@/server/services/dashboard";
import type { DocumentIndexItem } from "@/server/services/document-index";
import type { RequestItem } from "@/server/services/document-requests";
import type { NotificationItem } from "@/server/services/notifications";
import type { SignatureItem } from "@/server/services/signatures";
import type { DocumentDetail, DocumentItem, VersionItem } from "@/server/services/documents";
import type { MatterDetail, MatterListItem } from "@/server/services/matters";
import type { NoteItem } from "@/server/services/notes";
import type { TaskItem } from "@/server/services/tasks";
import { api, toQuery } from "./api-client";

export type {
  DocumentIndexItem,
  NotificationItem,
  SignatureItem,
  RequestItem,
  ActivityItem,
  DocumentDetail,
  DocumentItem,
  VersionItem,
  ClientDetail,
  ClientSummary,
  DashboardData,
  MatterDetail,
  MatterListItem,
  NoteItem,
  TaskItem,
};

export type Page<T> = { items: T[]; total: number; page: number; pageSize: number };
export type MatterPage = Page<MatterListItem> & { openCount: number; practiceAreas: string[] };

export type MatterListParams = {
  q?: string;
  status?: string;
  priority?: string;
  practiceArea?: string;
  archived?: string;
  sort?: string;
  dir?: string;
  page?: number;
  pageSize?: number;
};
export type ClientListParams = { q?: string; archived?: string; sort?: string; page?: number };

/** Query keys. Mutations invalidate by prefix (e.g. ["matters"] refreshes every matter query). */
export const keys = {
  dashboard: ["dashboard"] as const,
  matters: (params: MatterListParams) => ["matters", "list", params] as const,
  matter: (id: string) => ["matters", id] as const,
  tasks: (id: string, filter: TaskFilter) => ["matters", id, "tasks", filter] as const,
  notes: (id: string) => ["matters", id, "notes"] as const,
  activity: (id: string) => ["matters", id, "activity"] as const,
  documents: (id: string) => ["matters", id, "documents"] as const,
  requests: (id: string) => ["matters", id, "requests"] as const,
  signatures: (id: string) => ["matters", id, "signatures"] as const,
  document: (id: string, documentId: string) => ["matters", id, "documents", documentId] as const,
  clients: (params: ClientListParams) => ["clients", "list", params] as const,
  client: (id: string) => ["clients", id] as const,
  clientOptions: ["clients", "options"] as const,
  search: (q: string) => ["search", q] as const,
};

export const useDashboard = () =>
  useQuery({ queryKey: keys.dashboard, queryFn: () => api<DashboardData>("/api/dashboard") });

export const useMatters = (params: MatterListParams) =>
  useQuery({
    queryKey: keys.matters(params),
    queryFn: () => api<MatterPage>(`/api/matters${toQuery(params)}`),
    placeholderData: keepPreviousData,
  });

export const useMatter = (id: string) =>
  useQuery({ queryKey: keys.matter(id), queryFn: () => api<MatterDetail>(`/api/matters/${id}`) });

export const useTasks = (id: string, filter: TaskFilter) =>
  useQuery({
    queryKey: keys.tasks(id, filter),
    queryFn: () => api<{ items: TaskItem[] }>(`/api/matters/${id}/tasks${toQuery({ filter })}`),
    placeholderData: keepPreviousData,
  });

export const useNotes = (id: string) =>
  useQuery({
    queryKey: keys.notes(id),
    queryFn: () => api<{ items: NoteItem[] }>(`/api/matters/${id}/notes`),
  });

export const useMatterActivity = (id: string) =>
  useQuery({
    queryKey: keys.activity(id),
    queryFn: () => api<{ items: ActivityItem[] }>(`/api/matters/${id}/activity?limit=100`),
  });

export const useClients = (params: ClientListParams) =>
  useQuery({
    queryKey: keys.clients(params),
    queryFn: () => api<Page<ClientSummary>>(`/api/clients${toQuery(params)}`),
    placeholderData: keepPreviousData,
  });

export const useClient = (id: string) =>
  useQuery({ queryKey: keys.client(id), queryFn: () => api<ClientDetail>(`/api/clients/${id}`) });

export const useClientOptions = (enabled = true) =>
  useQuery({
    queryKey: keys.clientOptions,
    queryFn: () => api<{ items: { id: string; name: string }[] }>("/api/clients/options"),
    enabled,
  });

export type SearchResults = {
  matters: { id: string; reference: string; title: string; client: { name: string } }[];
  clients: { id: string; name: string; contactName: string }[];
  documents: { id: string; title: string; matter: { id: string; reference: string } }[];
};

export const useSearch = (q: string) =>
  useQuery({
    queryKey: keys.search(q),
    queryFn: () => api<SearchResults>(`/api/search${toQuery({ q })}`),
    enabled: q.length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

export const useDocuments = (matterId: string) =>
  useQuery({
    queryKey: keys.documents(matterId),
    queryFn: () => api<{ items: DocumentItem[] }>(`/api/matters/${matterId}/documents`),
  });

export const useDocument = (matterId: string, documentId: string) =>
  useQuery({
    queryKey: keys.document(matterId, documentId),
    queryFn: () => api<DocumentDetail>(`/api/matters/${matterId}/documents/${documentId}`),
  });

/** Fetches a fresh short-lived signed URL for one version (never cached: it expires in a minute). */
export const fetchVersionUrl = (
  matterId: string,
  documentId: string,
  versionId: string,
  disposition: "inline" | "attachment",
) =>
  api<{ url: string; expiresAt: string; fileName: string }>(
    `/api/matters/${matterId}/documents/${documentId}/versions/${versionId}/url?disposition=${disposition}`,
  );

export const useRequests = (matterId: string) =>
  useQuery({
    queryKey: keys.requests(matterId),
    queryFn: () => api<{ items: RequestItem[] }>(`/api/matters/${matterId}/requests`),
  });

export const useSignatures = (matterId: string) =>
  useQuery({
    queryKey: keys.signatures(matterId),
    queryFn: () => api<{ items: SignatureItem[] }>(`/api/matters/${matterId}/signatures`),
  });

export type NotificationList = { items: NotificationItem[]; unread: number };

/** Notifications poll every 30 seconds so client activity shows up without a reload. */
export const useNotifications = () =>
  useQuery({
    queryKey: ["notifications"],
    queryFn: () => api<NotificationList>("/api/notifications"),
    refetchInterval: 30_000,
  });

export type DocumentIndexParams = { q?: string; category?: string; origin?: string; page?: number };

export const useDocumentIndex = (params: DocumentIndexParams) =>
  useQuery({
    queryKey: ["documents", params],
    queryFn: () => api<Page<DocumentIndexItem>>(`/api/documents${toQuery(params)}`),
    placeholderData: keepPreviousData,
  });
