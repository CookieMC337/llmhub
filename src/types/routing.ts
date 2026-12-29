import type { PriceWindowRates } from "@/types/billing";
import type { ConnectAccountRef } from "@/types/connect";
import type { JsonMap } from "@/types/gateway";
import type { CapabilityEvidence } from "@/types/model-capabilities";
import type { AssignmentRow, ModelGeneration, SystemOneModel } from "@/types/providers";

export type RoutePool = "api" | "subscription" | "internal";

export type PublicPool = Exclude<RoutePool, "internal">;

export type PooledRoute = { kind: string; provider?: { kind: string; internal: boolean } | null };

export type PoolMismatchHint = {
  requested?: string;
  alias?: string;
  hasApiRoute?: boolean;
  hasSubscriptionRoute?: boolean;
};

export type Deployment = {
  id: string;
  kind: string;
  base_url: string;
  model: string;
  weight: number;
  cost_input_per_1k: number;
  cost_output_per_1k: number;
  provider_id: string;
};

export type ModelGroup = {
  alias: string;
  strategy: string;
  billing_mode: string;
  price_input_per_1k: number;
  price_output_per_1k: number;
  price_time_zone: string;
  price_windows: PriceWindowRates[];
  overflow_group: string;
  num_retries: number;
  fallback_groups: string[];
  deployments: Deployment[];
};

export type ResolvedModelGroup = ModelGroup & {
  mapped: ResolvedDeployment[];
  session_affinity: boolean;
  subscription_direct?: boolean;
};

export type DeploymentRow = {
  id: string;
  kind: string;
  baseUrl: string;
  model: string;
  weight: number;
  costInput: string;
  costOutput: string;
  providerId: string | null;
  provider: {
    id: string;
    kind: string;
    baseUrl: string;
    apiKey: string;
    zdr: boolean;
    retentionDays: number | null;
    region: string;
    noTraining: boolean;
    enabled: boolean;
    restricted: boolean;
    internal: boolean;
    maxConcurrency?: number | null;
    adaptiveConcurrency?: boolean;
    usageCeiling?: number;
    assignments: AssignmentRow[];
    login: { status: string } | null;
    connect?: ConnectAccountRef | null;
  } | null;
};

export type ContextSource = "reported" | "borrowed";

export type ContextWindow = { tokens: number; source: ContextSource; from?: string };

export type ModelFacts = {
  systemOne?: SystemOneModel;
  serviceTiers?: string[];
  accessPrograms?: string[];
  variants?: string[];
  generation?: ModelGeneration;
  contextLength?: number;
  contextSource?: ContextSource;
} & Omit<CapabilityEvidence, "features">;

export type WindowProvider = { id: string; name: string; kind: string; discovered: unknown };

export type WindowRoute = { groupAlias: string; providerId: string | null; model: string };

export type KnownWindow = { vendor: string; tokens: number; from: string };

export type ContextIndex = {
  reported: ReadonlyMap<string, number>;
  named: ReadonlyMap<string, readonly KnownWindow[]>;
  kinds: ReadonlyMap<string, string>;
  labels: ReadonlyMap<string, string>;
  groups: ReadonlyMap<string, readonly WindowRoute[]>;
  memberOf: ReadonlyMap<string, readonly string[]>;
};

export type ResolvedDeployment = Deployment & {
  provider?: DeploymentRow["provider"];
  facts?: ModelFacts;
  merge_system_messages?: boolean;
};

export type FactTarget = Pick<ResolvedDeployment, "kind" | "model" | "provider_id" | "facts">;

export type PooledFactTarget = FactTarget & { pool: RoutePool };

export type ServiceTarget = { kind: string; model: string; facts?: ModelFacts };

export type WeightedChoice = { id: string; weight: number };

export type QuotaForecast = { reset: number; unusedPercent: number };

type QuotaScore = {
  pressure: number;
  reset: number;
  ceiling?: number;
  forecasts?: QuotaForecast[];
};

export type QuotaScores = Map<string, QuotaScore>;

export type AccountPin = { providerId: string; handoffAt: number };

export type AffinityOutcome = "hit" | "spill" | "failover" | "new" | "off";

export type SessionAffinity = { outcome: AffinityOutcome; key: string };

export type AffinityRequest = { body: JsonMap | null; headers?: Record<string, string>; scope: string };

export type RunAffinity = { request: AffinityRequest; sessions: Map<string, string>; failed: Set<string> };

export type RunRouting = { session: string; tried: Set<string>; signal?: AbortSignal; affinity?: RunAffinity };

export type ConcurrencyWaiter = { grant: () => void };

export type ConcurrencyGate = { active: number; limit: number; queue: ConcurrencyWaiter[] };

export type PermitOptions = { waitMs?: number; signal?: AbortSignal; limited?: () => Error };

export type ConcurrencyTarget = { key: string; limit: number; adaptive: boolean };

export type RouteEntry = {
  alias: string;
  root: string;
  pool: RoutePool;
  relaxed: boolean;
  estimated: boolean;
  requested?: string;
};

export type ContextDemand = { input: number; output: number };

export type ContextPlan = "open" | "narrowed" | "tight" | "short";

export type ContextDecision = Exclude<ContextPlan, "open"> | "deferred" | "overflow" | "rejected";

export type RouterWait = { retryAt: number; limited: boolean; kinds: string[] };
