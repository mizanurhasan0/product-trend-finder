"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { api } from "./api";
import type {
  AdminOverview,
  AdminRole,
  AdminUser,
  AiUsage,
  Alert,
  AlertCondition,
  AuditEntry,
  CollectionJob,
  CompetitionAnalysis,
  Country,
  NicheDetail,
  NicheList,
  NotificationPage,
  PricingAnalysis,
  ProfitEstimate,
  SavedProduct,
  ScoringConfig,
  SystemEvent,
  SystemHealth,
  AiStatus,
  AskResponse,
  Conversation,
  ConversationSummary,
  Page,
  ReportDetail,
  ReportStatus,
  ReportSummary,
  DashboardSummary,
  ImportResult,
  KeywordSeries,
  Me,
  ProductDetail,
  ProductList,
  ProductMarket,
  SourceInfo,
  TrendsList,
} from "./types";

export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    queryFn: () => api.request<Me>("GET", "/auth/me"),
    retry: false,
    staleTime: 60_000,
  });

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.request<void>("POST", "/auth/logout", { body: {} }),
    onSettled: () => qc.clear(),
  });
}

export const useDashboard = () => {
  const country = useCountry();
  return useQuery({
    queryKey: ["dashboard", country],
    queryFn: () =>
      api.request<DashboardSummary>("GET", "/dashboard/summary", { query: { country } }),
  });
};

export interface ProductFilters {
  q?: string;
  sort?: string;
  scored?: string;
  trend?: string;
  categoryId?: string;
  page?: number;
}
export const useProducts = (f: ProductFilters, pageSize = 20) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["products", f, country, pageSize],
    queryFn: () =>
      api.request<ProductList>("GET", "/products", { query: { ...f, country, pageSize } }),
    placeholderData: keepPreviousData,
  });
};

export const useProduct = (id: string | undefined) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["product", id, country],
    enabled: !!id,
    queryFn: () => api.request<ProductDetail>("GET", `/products/${id}`, { query: { country } }),
  });
};

export const useProductMarket = (id: string) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["product-market", id, country],
    queryFn: () =>
      api.request<ProductMarket>("GET", `/products/${id}/market`, { query: { country } }),
  });
};

export const useKeywordSeries = (keywordId: string | undefined) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["series", keywordId, country],
    enabled: !!keywordId,
    queryFn: () =>
      api.request<KeywordSeries>("GET", `/keywords/${keywordId}/series`, { query: { country } }),
  });
};

export const useTrends = (status: string | undefined, page: number) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["trends", status, page, country],
    queryFn: () =>
      api.request<TrendsList>("GET", "/trends", { query: { status, page, pageSize: 20, country } }),
    placeholderData: keepPreviousData,
  });
};

export const useSources = (enabled: boolean) =>
  useQuery({
    queryKey: ["sources"],
    enabled,
    queryFn: () => api.request<SourceInfo[]>("GET", "/admin/sources"),
  });

export function useSourceActions() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["sources"] });
  return {
    setStatus: useMutation({
      mutationFn: (v: { key: string; status: "enabled" | "disabled" }) =>
        api.request("POST", "/admin/sources", { body: v }),
      onSuccess: refresh,
    }),
    setCredentials: useMutation({
      mutationFn: (v: { key: string; field: string; value: string }) =>
        api.request("PUT", `/admin/sources/${v.key}/credentials`, {
          body: { values: { [v.field]: v.value } },
        }),
      onSuccess: refresh,
    }),
    importFile: useMutation({
      mutationFn: (v: {
        key: string;
        country: string;
        format: "csv" | "json";
        content: string;
        fileName: string;
      }) =>
        api.request<ImportResult>("POST", `/admin/sources/${v.key}/import`, {
          body: { country: v.country, format: v.format, content: v.content, fileName: v.fileName },
        }),
      onSuccess: () => {
        void refresh();
        void qc.invalidateQueries({ queryKey: ["dashboard"] });
      },
    }),
  };
}

// ---- AI advisor and reports ----
export const useAiStatus = () =>
  useQuery({
    queryKey: ["ai-status"],
    queryFn: () => api.request<AiStatus>("GET", "/ai/status"),
    staleTime: 5 * 60_000,
  });

export const useConversations = () =>
  useQuery({
    queryKey: ["conversations"],
    queryFn: () =>
      api.request<Page<ConversationSummary>>("GET", "/ai/conversations", {
        query: { pageSize: 50 },
      }),
  });

export const useConversation = (id: string | undefined) =>
  useQuery({
    queryKey: ["conversation", id],
    enabled: !!id,
    queryFn: () => api.request<Conversation>("GET", `/ai/conversations/${id}`),
  });

export function useAsk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { question: string; conversationId?: string }) =>
      api.request<AskResponse>("POST", "/ai/ask", { body }),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ["conversations"] });
      void qc.invalidateQueries({ queryKey: ["conversation", res.conversationId] });
    },
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.request<void>("DELETE", `/ai/conversations/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["conversations"] }),
  });
}

const inProgress = (s: ReportStatus) => s === "pending" || s === "running";

export const useReports = () =>
  useQuery({
    queryKey: ["reports"],
    queryFn: () =>
      api.request<Page<ReportSummary>>("GET", "/ai/reports", { query: { pageSize: 50 } }),
    refetchInterval: (q) => (q.state.data?.items.some((r) => inProgress(r.status)) ? 3000 : false),
  });

export const useReport = (id: string) =>
  useQuery({
    queryKey: ["report", id],
    queryFn: () => api.request<ReportDetail>("GET", `/ai/reports/${id}`),
    refetchInterval: (q) => (q.state.data && inProgress(q.state.data.status) ? 3000 : false),
  });

export const useSharedReport = (token: string) =>
  useQuery({
    queryKey: ["shared-report", token],
    queryFn: () => api.request<ReportDetail>("GET", `/ai/shared/${token}`),
    retry: false,
  });

export function useCreateReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { kind: "product" | "market"; productId?: string; language: "en" | "bn" }) =>
      api.request<ReportSummary>("POST", "/ai/reports", { body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["reports"] }),
  });
}

export function useShareReport(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (shared: boolean) =>
      api.request<ReportSummary>("PUT", `/ai/reports/${id}/share`, { body: { shared } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["report", id] }),
  });
}

export function useDeleteReport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.request<void>("DELETE", `/ai/reports/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["reports"] }),
  });
}

// ---- Phase 7: country, market, saved, alerts, notifications, admin ----

interface CountryState {
  country: string | undefined;
  setCountry: (c: string) => void;
}
/** Active market. Undefined until chosen: the API then uses the first enabled country. */
export const useCountryStore = create<CountryState>()(
  persist((set) => ({ country: undefined, setCountry: (country) => set({ country }) }), {
    name: "gpi-country",
    skipHydration: true,
  }),
);
export const useCountry = () => useCountryStore((s) => s.country);

export const useCountries = () =>
  useQuery({
    queryKey: ["countries"],
    queryFn: () => api.request<Country[]>("GET", "/countries"),
    staleTime: 10 * 60_000,
  });

export const useNiches = () => {
  const country = useCountry();
  return useQuery({
    queryKey: ["niches", country],
    queryFn: () => api.request<NicheList>("GET", "/niches", { query: { country } }),
  });
};
export const useNiche = (id: string) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["niche", id, country],
    queryFn: () => api.request<NicheDetail>("GET", `/niches/${id}`, { query: { country } }),
  });
};

export const useCompetition = (productId: string | undefined) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["competition", productId, country],
    enabled: !!productId,
    queryFn: () =>
      api.request<CompetitionAnalysis>("POST", "/competitors/analyze", {
        body: { productId, country },
      }),
  });
};
export const usePricing = (productId: string | undefined, targetPrice: number | undefined) => {
  const country = useCountry();
  return useQuery({
    queryKey: ["pricing", productId, country, targetPrice],
    enabled: !!productId,
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.request<PricingAnalysis>("POST", "/pricing/analyze", {
        body: { productId, country, targetPrice },
      }),
  });
};

export const useProfitHistory = () =>
  useQuery({
    queryKey: ["profit-history"],
    queryFn: () =>
      api.request<Page<ProfitEstimate>>("GET", "/profit/history", { query: { pageSize: 20 } }),
  });
export function useSaveProfit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api.request<{ id: string | null }>("POST", "/profit/calculate", {
        body: { ...body, save: true },
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["profit-history"] }),
  });
}
export function useDeleteProfit() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.request<void>("DELETE", `/profit/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["profit-history"] }),
  });
}

export const useSaved = () =>
  useQuery({
    queryKey: ["saved"],
    queryFn: () =>
      api.request<Page<SavedProduct>>("GET", "/saved-products", { query: { pageSize: 100 } }),
  });
export const useSavedIds = () =>
  useQuery({
    queryKey: ["saved-ids"],
    queryFn: () => api.request<string[]>("GET", "/saved-products/ids"),
  });
export function useToggleSaved() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, saved }: { productId: string; saved: boolean }) =>
      saved
        ? api.request<void>("DELETE", `/saved-products/${productId}`)
        : api.request<unknown>("POST", "/saved-products", { body: { productId } }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["saved"] });
      void qc.invalidateQueries({ queryKey: ["saved-ids"] });
    },
  });
}
export function useUpdateSavedNote() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, note }: { id: string; note: string | null }) =>
      api.request<unknown>("PATCH", `/saved-products/${id}`, { body: { note } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["saved"] }),
  });
}

export const useAlerts = () =>
  useQuery({
    queryKey: ["alerts"],
    queryFn: () => api.request<Alert[]>("GET", "/alerts"),
    // New alerts are evaluated by the worker within seconds: poll until each has been checked.
    refetchInterval: (q) =>
      q.state.data?.some((a) => a.isActive && !a.lastEvaluatedAt) ? 3000 : false,
  });
export function useCreateAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      name: string;
      productId: string;
      country?: string;
      condition: AlertCondition;
    }) => api.request<Alert>("POST", "/alerts", { body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}
export function useUpdateAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: { id: string; isActive?: boolean; name?: string }) =>
      api.request<Alert>("PATCH", `/alerts/${id}`, { body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}
export function useDeleteAlert() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.request<void>("DELETE", `/alerts/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["alerts"] }),
  });
}

export const useNotifications = (enabled = true) =>
  useQuery({
    queryKey: ["notifications"],
    enabled,
    queryFn: () =>
      api.request<NotificationPage>("GET", "/notifications", { query: { pageSize: 20 } }),
    refetchInterval: 60_000,
  });
export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string | "all") =>
      id === "all"
        ? api.request<unknown>("POST", "/notifications/read-all", { body: {} })
        : api.request<void>("POST", `/notifications/${id}/read`, { body: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });
}

// admin
export const useAdminOverview = () =>
  useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => api.request<AdminOverview>("GET", "/admin/overview"),
  });
export const useAdminUsers = (q: string, status: string | undefined, page: number) =>
  useQuery({
    queryKey: ["admin-users", q, status, page],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.request<Page<AdminUser>>("GET", "/admin/users", {
        query: { q: q || undefined, status, page, pageSize: 20 },
      }),
  });
export function useUpdateUser() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id: string;
      status?: "active" | "suspended";
      roles?: string[];
    }) => api.request<unknown>("PATCH", `/admin/users/${id}`, { body }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin-users"] }),
  });
}
export const useAdminRoles = () =>
  useQuery({
    queryKey: ["admin-roles"],
    queryFn: () => api.request<AdminRole[]>("GET", "/admin/roles"),
  });
export const useAuditLogs = (action: string, page: number) =>
  useQuery({
    queryKey: ["audit", action, page],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.request<Page<AuditEntry>>("GET", "/admin/audit-logs", {
        query: { action: action || undefined, page, pageSize: 25 },
      }),
  });
export const useAiUsage = () =>
  useQuery({
    queryKey: ["ai-usage"],
    queryFn: () => api.request<AiUsage>("GET", "/admin/ai-usage"),
  });
export const useScoringConfig = () =>
  useQuery({
    queryKey: ["scoring-config"],
    queryFn: () => api.request<ScoringConfig>("GET", "/admin/scoring"),
  });
export const useSystemEvents = (level: string | undefined, page: number) =>
  useQuery({
    queryKey: ["system-events", level, page],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.request<Page<SystemEvent>>("GET", "/admin/system-events", {
        query: { level, page, pageSize: 25 },
      }),
  });
export const useDataStatus = () =>
  useQuery({
    queryKey: ["data-status"],
    queryFn: () =>
      api.request<{ demoData: boolean; demoSources: string[] }>("GET", "/meta/data-status"),
    staleTime: 5 * 60_000,
  });
export const useSystemHealth = () =>
  useQuery({
    queryKey: ["system-health"],
    queryFn: () => api.request<SystemHealth>("GET", "/admin/system-health"),
    refetchInterval: 15_000,
  });
export const useJobs = (status: string | undefined, page: number) =>
  useQuery({
    queryKey: ["jobs", status, page],
    placeholderData: keepPreviousData,
    queryFn: () =>
      api.request<Page<CollectionJob>>("GET", "/admin/jobs", {
        query: { status, page, pageSize: 20 },
      }),
  });
export function useRetryJob() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api.request<unknown>("POST", `/admin/jobs/${id}/retry`, { body: {} }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["jobs"] }),
  });
}
