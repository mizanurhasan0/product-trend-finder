import type { AdvisorAnswerDto, EvidenceItem, GroundedStatementDto } from "@gpi/shared-types";
import type { DataProvenance, TrendStatus } from "@gpi/shared-types";

export interface Me {
  id: string;
  email: string;
  name: string;
  locale: string;
  roles: string[];
  permissions: string[];
}

export interface Scores {
  status: "scored" | "insufficient_data";
  demand: number | null;
  growth: number | null;
  competition: number | null;
  opportunity: number | null;
  confidence: number | null;
  computedAt: string;
  provenance: "estimated";
}

export interface Page<T> {
  items: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export interface ProductListItem {
  id: string;
  canonicalName: string;
  nameBn: string | null;
  brand: string | null;
  categoryId: string | null;
  /** Strongest latest trend classification among the product's keywords. */
  trendStatus: TrendStatus | null;
  score: Scores | null;
}
export type ProductList = Page<ProductListItem> & { country: string; note: string };

export interface TrendEventView {
  keyword: string | null;
  keywordId?: string;
  metric: string | null;
  status: TrendStatus;
  explanation: string;
  statistics: {
    metrics?: Record<string, number | string | null>;
    rule?: string;
    source?: string;
    dataIssues?: string[];
  };
  detectedAt: string;
  rulesVersion: string | null;
}

export interface ScoreComponent {
  name: string;
  score: number | null;
  provenance: DataProvenance;
  explanation: string;
}

export interface ProductDetail {
  country: string;
  product: {
    id: string;
    canonicalName: string;
    nameBn: string | null;
    brand: string | null;
    description: string | null;
  };
  keywords: { id: string; text: string; language: string; origin: string }[];
  score:
    | (Scores & {
        scoreVersion: string;
        methodology: {
          components: ScoreComponent[];
          opportunityBreakdown: {
            term: string;
            weight: number;
            effectiveWeight: number;
            value: number | null;
            used: boolean;
          }[];
          weightCoverage: number;
          missing: string[];
          warnings: string[];
        };
      })
    | null;
  scoreNote: string;
  trends: TrendEventView[];
  forecasts: { keyword: string | null; metric: string; model: string; note: string }[];
}

export interface ProductMarket {
  listingCount: number;
  sellerCount: number;
  currencies: string[];
  mixedCurrencies: boolean;
  asOf: string | null;
  price: {
    currency: string;
    min: number | null;
    p25: number | null;
    median: number | null;
    p75: number | null;
    max: number | null;
  } | null;
  priceHistory: { date: string; currency: string; median: number | null; listings: number }[];
  provenance: DataProvenance;
  note: string;
}

export interface KeywordSeries {
  keyword: { id: string; text: string; language: string };
  metric: string;
  unit: string | null;
  methodology: string | null;
  sources: string[];
  points: { date: string; value: number; provenance: DataProvenance; source: string }[];
  trend: {
    status: TrendStatus;
    explanation: string;
    statistics: TrendEventView["statistics"];
    detectedAt: string;
  } | null;
  forecast: {
    model: string;
    points: { date: string; value: number; lower: number; upper: number }[];
    note: string;
  } | null;
}

export interface DashboardSummary {
  country: string;
  currency: { code: string; symbol: string };
  products: { tracked: number; scored: number; insufficientData: number; notAnalysed: number };
  trendDistribution: Partial<Record<TrendStatus, number>>;
  spotlight: {
    keywordId: string;
    keyword: string;
    productId: string | null;
    status: TrendStatus;
    explanation: string;
    growthPct: number | null;
  }[];
  topOpportunities: {
    id: string;
    name: string;
    nameBn: string | null;
    opportunity: number;
    demand: number | null;
    growth: number | null;
    competition: number | null;
    confidence: number | null;
    computedAt: string;
  }[];
  dataCoverage: {
    key: string;
    name: string;
    status: string;
    kind: string;
    observations: number;
    firstObserved: string | null;
    lastObserved: string | null;
  }[];
  listings: { count: number; latestPriceAt: string | null };
}

export interface TrendsList extends Page<{
  keyword: string;
  keywordId: string;
  productId: string | null;
  metric: string;
  status: TrendStatus;
  explanation: string;
  statistics: TrendEventView["statistics"];
  detectedAt: string;
}> {
  country: string;
}

export interface SourceInfo {
  key: string;
  name: string;
  mode: "live" | "dataset_only" | "unavailable";
  availabilityNote: string;
  officialDocsUrl: string | null;
  setupInstructions: string[];
  requiredCredentials: string[];
  credentialsConfigured: boolean | null;
  importProfile: string | null;
  importColumns: { name: string; required: boolean; notes?: string }[];
  status: "enabled" | "disabled";
  quotaUsedToday: number | null;
  dailyQuota: number | null;
  lastHealthOk: boolean | null;
}

export interface ImportResult {
  totalRows: number;
  accepted: number;
  duplicates: number;
  rejected: number;
  errors: { row: number; message: string }[];
}

// ---- AI (Phase 6) ----
export type { AdvisorAnswerDto, EvidenceItem, GroundedStatementDto };

export interface AiStatus {
  llm: { enabled: boolean; provider?: string; model?: string };
  embeddings: { enabled: boolean; provider?: string; model?: string };
}

export interface AssistantMessage {
  role: "assistant";
  answer: AdvisorAnswerDto;
  evidence: EvidenceItem[];
  analysis: { intent: string; language: string; countryCodes: string[] };
  model: string;
  createdAt: string;
}
export interface UserMessage {
  role: "user";
  content: string;
  createdAt: string;
}
export type ConversationMessage = UserMessage | AssistantMessage;

export interface AskResponse {
  conversationId: string;
  message: AssistantMessage;
}
export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}
export interface Conversation extends ConversationSummary {
  messages: ConversationMessage[];
}
export interface Page<T> {
  items: T[];
  meta: { page: number; pageSize: number; total: number; totalPages: number };
}

export type ReportStatus = "pending" | "running" | "completed" | "failed";
export interface ReportSummary {
  id: string;
  kind: "product" | "market";
  title: string;
  status: ReportStatus;
  language: "en" | "bn";
  productId: string | null;
  isShared: boolean;
  createdAt: string;
  completedAt: string | null;
}
export interface ReportContent {
  title: string;
  executiveSummary: string;
  sections: { heading: string; findings: GroundedStatementDto[] }[];
  opportunities: GroundedStatementDto[];
  risks: GroundedStatementDto[];
  recommendations: {
    body: string;
    kind: "opportunity" | "risk" | "action";
    confidence: "low" | "medium" | "high";
    evidenceIds: string[];
    provenance: DataProvenance;
  }[];
  missingData: string[];
  warnings: string[];
  evidence: EvidenceItem[];
}
export interface ReportDetail extends ReportSummary {
  content: ReportContent | null;
  methodology: string | null;
  limitations: string[];
  periodStart: string | null;
  periodEnd: string | null;
  model: string | null;
  error: string | null;
  shareToken: string | null;
  country: { code: string; name: string; currency: string } | null;
  sources: { id: string; title: string; excerpt: string | null; observedAt: string | null }[];
}

// ---- Phase 7 ----
export interface Country {
  id: string;
  code: string;
  name: string;
  currencyCode: string;
  currencySymbol: string;
  enabled: boolean;
}

export interface ProductRef {
  id: string;
  name: string;
  nameBn: string | null;
}

export interface CompetitionAnalysis {
  country: string;
  product: ProductRef;
  provenance: DataProvenance;
  note: string;
  summary: { listings: number; sellers: number; marketplaces: number; asOf: string | null };
  competitionScore: {
    value: number;
    confidence: number | null;
    computedAt: string;
    provenance: DataProvenance;
  } | null;
  listings: {
    id: string;
    title: string;
    url: string | null;
    source: string;
    seller: string | null;
    price: number | null;
    currency: string | null;
    rating: number | null;
    reviewCount: number | null;
    observedAt: string | null;
    firstSeenAt: string | null;
  }[];
  sellers: {
    id: string | null;
    name: string;
    listings: number;
    rating: number | null;
    ratingCount: number | null;
    minPrice: number | null;
    maxPrice: number | null;
    currencies: string[];
    sources: string[];
  }[];
  presence: {
    source: string;
    name: string;
    listings: number;
    sellers: number;
    asOf: string | null;
  }[];
  reviews: {
    ratedListings: number;
    averageRating: number | null;
    totalReviews: number | null;
    listingsWithReviewCount: number;
  };
  category: {
    id: string;
    name: string;
    nameBn: string | null;
    products: number;
    listings: number;
    sellers: number;
  } | null;
  priceHistory: PriceMonth[];
}
export interface PriceMonth {
  month: string;
  currency: string;
  median: number | null;
  min: number | null;
  max: number | null;
  observations: number;
}
export interface PricingAnalysis {
  country: string;
  product: ProductRef;
  provenance: DataProvenance;
  note: string;
  warning?: string;
  currency: string | null;
  listings: number;
  stats: {
    min: number;
    p25: number;
    median: number;
    p75: number;
    max: number;
    mean: number;
  } | null;
  buckets: { from: number; to: number; listings: number }[];
  target: {
    price: number;
    percentile: number;
    listingsBelow: number;
    listingsAbove: number;
    position: "below_typical" | "within_typical" | "above_typical";
  } | null;
  history: PriceMonth[];
}

export interface Niche {
  id: string;
  slug: string;
  name: string;
  nameBn: string | null;
  products: number;
  scoredProducts: number;
  averages: {
    opportunity: number;
    demand: number;
    growth: number;
    competition: number | null;
    provenance: DataProvenance;
  } | null;
  risingKeywords: number;
  listings: number;
}
export interface NicheList {
  country: string;
  note: string;
  items: Niche[];
}
export interface NicheDetail extends Niche {
  country: string;
  note: string;
  productList: {
    id: string;
    name: string;
    nameBn: string | null;
    status: string | null;
    opportunity: number | null;
    demand: number | null;
    growth: number | null;
    competition: number | null;
    confidence: number | null;
  }[];
}

export interface ProfitEstimate {
  id: string;
  productId: string | null;
  productName: string | null;
  currency: string;
  inputs: Record<string, unknown> & { label?: string | null };
  outputs: {
    netProfitPerUnit: number | null;
    profitMarginPct: number | null;
    breakEvenPrice: number | null;
  };
  createdAt: string;
}

export interface SavedProduct {
  id: string;
  productId: string;
  note: string | null;
  savedAt: string;
  product: { name: string; nameBn: string | null; category: string | null };
  score: {
    opportunity: number | null;
    demand: number | null;
    growth: number | null;
    competition: number | null;
    confidence: number | null;
    computedAt: string;
  } | null;
}

export type AlertCondition =
  | { kind: "trend_status"; statuses: string[] }
  | {
      kind: "score_threshold";
      score: "opportunity" | "demand" | "growth" | "competition" | "confidence";
      op: "gte" | "lte";
      value: number;
    }
  | { kind: "price_change"; direction: "drop" | "rise" | "any"; pct: number };
export interface Alert {
  id: string;
  name: string;
  kind: AlertCondition["kind"];
  condition: AlertCondition;
  isActive: boolean;
  lastState: "met" | "not_met" | "no_data" | null;
  lastEvaluatedAt: string | null;
  lastTriggeredAt: string | null;
  createdAt: string;
  product: ProductRef;
  country: string | null;
}
export interface Notification {
  id: string;
  alertId: string | null;
  kind: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}
export interface NotificationPage extends Page<Notification> {
  unread: number;
}

// ---- admin ----
export interface AdminOverview {
  users: { total: number; active: number; suspended: number; new7d: number; active7d: number };
  data: {
    products: number;
    observations: number;
    listings: number;
    sourcesEnabled: number;
    sourcesTotal: number;
  };
  jobs: { failed24h: number; active: number; completed24h: number };
  ai: AiStatus & {
    tokens30d: number;
    reports30d: number;
    failedReports30d: number;
    conversations30d: number;
  };
  recentErrors: { id: number; source: string; message: string; createdAt: string }[];
}
export interface AdminUser {
  id: string;
  email: string;
  name: string;
  status: "active" | "suspended";
  locale: string;
  roles: string[];
  createdAt: string;
  lastLoginAt: string | null;
}
export interface AdminRole {
  name: string;
  description: string | null;
  permissions: string[];
  users: number;
}
export interface AuditEntry {
  id: number;
  action: string;
  userId: string | null;
  email: string | null;
  entityType: string | null;
  entityId: string | null;
  ip: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}
export interface AiUsage {
  status: AiStatus;
  note: string;
  daily: { day: string; tokens: number; calls: number }[];
  byModel: { model: string; purpose: string; tokens: number; calls: number }[];
  topUsers: { email: string; tokens: number; calls: number }[];
  reports: Record<string, number>;
}
export interface ScoringConfig {
  note: string;
  versions: {
    id: string;
    version: string;
    config: Record<string, unknown>;
    methodology: string;
    isActive: boolean;
    scores: number;
    createdAt: string;
  }[];
}
export interface SystemEvent {
  id: number;
  level: "info" | "warn" | "error";
  source: string;
  message: string;
  data: Record<string, unknown>;
  createdAt: string;
}
export interface CollectionJob {
  id: string;
  source: string;
  queue: string;
  status: string;
  params: Record<string, unknown>;
  itemsCollected: number | null;
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}
export interface SystemHealth {
  status: string;
  checks: Record<string, { status: string; latencyMs?: number; error?: string }>;
  queues: {
    name: string;
    waiting: number;
    active: number;
    delayed: number;
    failed: number;
    completed: number;
    workers: number;
  }[];
  sources: { key: string; quotaUsedToday: number }[];
}
