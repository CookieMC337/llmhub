import "server-only";

import db, { type Queryable } from "@/lib/db/prisma";
import { arrays } from "@/lib/db/sql";
import { requirePlatformPermission } from "@/lib/auth/guards";
import { hasPerm, PERMISSIONS } from "@/lib/auth/permissions";
import { writeAudit, writeAudits } from "@/lib/audit";
import { isReservedAlias, modelAlias } from "@/lib/gateway/catalog/model-alias";
import { extraNameProblem, extraNamesOf, hiddenExtraNamesOf, MAX_EXTRA_NAMES } from "@/lib/gateway/catalog/model-names";
import { splitVariant, variantAlias, variantsOf } from "@/lib/gateway/catalog/model-variants";
import { forgetAccountPolicies } from "@/lib/gateway/routing/account-routing";
import { forgetDeploymentPins } from "@/lib/gateway/routing/deployment-affinity";
import { forgetModelNames } from "@/lib/gateway/routing/name-route";
import { forgetMediaPrices } from "@/lib/gateway/media/media-price-cache";
import { forgetMediaCatalog } from "@/lib/gateway/media/media-catalog";
import { BUILDER_JEV_MODEL_KEY, BUILDER_MODEL_KEY } from "@/schemas/mcp";
import { asStringArray, KNOWN_BILLING_MODES, KNOWN_KINDS, KNOWN_STRATEGIES } from "@/lib/gateway/core";
import { contextIndex, resolveContextWindow } from "@/lib/gateway/routing/context-sources";
import { catalogPricesOf, discoveredOf, priceForUpstream } from "@/lib/gateway/upstreams/provider-prices";
import { sameBaseUrl, upstreamBaseUrl } from "@/lib/gateway/upstreams/base-url";
import {
  clockMinute,
  isTimeZone,
  MAX_PRICE_WINDOWS,
  minuteClock,
  scheduleOverlaps,
  validPrice,
  windowValid,
} from "@/lib/gateway/billing/price-schedule";
import { reportedCapabilities } from "@/lib/models/capabilities";
import type { CapabilityFlags } from "@/types/model-capabilities";
import type { ContextWindowView, DeploymentInput, ModelVariant, PriceWindow } from "@/types/models";
import type { ContextIndex, WindowRoute } from "@/types/routing";
import type { Permission } from "@/types/auth";
import { money } from "@/lib/utils/money";
import { isJevSource } from "@/lib/gateway/catalog/jev-source";

function strategyOf(v: string | undefined, fallback = "least_inflight"): string {
  const s = (v ?? "").trim();
  return KNOWN_STRATEGIES.has(s) ? s : fallback;
}

function kindOf(v: string | undefined): string {
  const s = (v ?? "").trim();
  return KNOWN_KINDS.has(s) ? s : "openai_compat";
}

const VENDOR_MAX = 60;
const DISPLAY_NAME_MAX = 120;
const SETTING_ENTERPRISE = "enterprise";

function labelOf(v: string | undefined, fallback: string, max: number): string {
  if (v === undefined) return fallback;
  return v.trim().slice(0, max);
}

function billingModeOf(v: string | undefined, fallback = "routed"): string {
  const s = (v ?? "").trim();
  return KNOWN_BILLING_MODES.has(s) ? s : fallback;
}

function priceOf(v: number | undefined, fallback: number): number {
  if (v === undefined) return fallback;
  const n = Number(v);
  if (!validPrice(n)) throw new Error("VALIDATION");
  return n;
}

function timeZoneOf(v: string | undefined, fallback: string): string {
  if (v === undefined) return fallback;
  const zone = v.trim();
  if (!isTimeZone(zone)) throw new Error("VALIDATION");
  return zone;
}

function priceWindowsOf(windows: PriceWindow[] | undefined) {
  if (windows === undefined) return undefined;
  if (windows.length > MAX_PRICE_WINDOWS || !windows.every(windowValid)) {
    throw new Error("VALIDATION");
  }
  if (scheduleOverlaps(windows)) throw new Error("PRICE_WINDOWS_OVERLAP");
  return windows.map((w) => ({
    startMinute: clockMinute(w.start)!,
    endMinute: clockMinute(w.end)!,
    priceInput: String(Number(w.priceInput)),
    priceOutput: String(Number(w.priceOutput)),
  }));
}

function groupRows(q: Queryable = db) {
  return q.orm.public.ModelGroup.include("deployments").include("priceWindows", (windows) =>
    windows.select("startMinute", "endMinute", "priceInput", "priceOutput").orderBy((window) => window.startMinute.asc()),
  );
}

function findGroup(alias: string) {
  return groupRows().where({ alias }).first();
}

type PriceWindowRow = {
  startMinute: number;
  endMinute: number;
  priceInput: string;
  priceOutput: string;
};

function mapPriceWindow(w: PriceWindowRow): PriceWindow {
  return {
    start: minuteClock(w.startMinute),
    end: minuteClock(w.endMinute),
    priceInput: money(w.priceInput),
    priceOutput: money(w.priceOutput),
  };
}

function fallbacksOf(v: unknown): string[] {
  const list = typeof v === "string" ? v.split(",") : asStringArray(v);
  return [...new Set(list.map(modelAlias).filter(Boolean))];
}

function mapDeployment(d: {
  id: string;
  groupAlias: string;
  kind: string;
  baseUrl: string;
  model: string;
  weight: number;
  costInput: string;
  costOutput: string;
  providerId: string | null;
}) {
  return {
    id: d.id,
    groupAlias: d.groupAlias,
    kind: d.kind,
    baseUrl: d.baseUrl,
    model: d.model,
    weight: d.weight,
    costInput: money(d.costInput),
    costOutput: money(d.costOutput),
    providerId: d.providerId,
  };
}

function groupAudit(g: {
  alias: string;
  enabled: boolean;
  vendor: string;
  displayName: string;
  autoRoutes: boolean | null;
  variants: unknown;
  extraNames: unknown;
  hiddenExtraNames?: unknown;
  subscriptionDirect: boolean;
  mergeSystemMessages: boolean;
  sessionAffinity: boolean;
  strategy: string;
  billingMode: string;
  priceInput: string;
  priceOutput: string;
  priceTimeZone: string;
  overflowGroup: string;
  numRetries: number;
  fallbackGroups: unknown;
  deployments?: Parameters<typeof mapDeployment>[0][];
  priceWindows?: PriceWindowRow[];
}) {
  const extraNames = extraNamesOf(g.extraNames);
  return {
    alias: g.alias,
    enabled: g.enabled,
    vendor: g.vendor,
    displayName: g.displayName,
    autoRoutes: g.autoRoutes,
    variants: variantsOf(g.variants),
    extraNames,
    hiddenExtraNames: hiddenExtraNamesOf(g.hiddenExtraNames, extraNames),
    subscriptionDirect: g.subscriptionDirect,
    mergeSystemMessages: g.mergeSystemMessages,
    sessionAffinity: g.sessionAffinity,
    strategy: g.strategy,
    billingMode: g.billingMode,
    priceInput: money(g.priceInput),
    priceOutput: money(g.priceOutput),
    priceTimeZone: g.priceTimeZone,
    priceWindows: (g.priceWindows ?? []).map(mapPriceWindow),
    overflowGroup: g.overflowGroup,
    numRetries: g.numRetries,
    fallbackGroups: asStringArray(g.fallbackGroups),
    deployments: (g.deployments ?? []).map(mapDeployment),
  };
}

function mapGroup(g: {
  alias: string;
  enabled: boolean;
  vendor: string;
  displayName: string;
  autoRoutes: boolean | null;
  variants: unknown;
  extraNames: unknown;
  hiddenExtraNames?: unknown;
  subscriptionDirect: boolean;
  mergeSystemMessages: boolean;
  sessionAffinity: boolean;
  strategy: string;
  billingMode: string;
  priceInput: string;
  priceOutput: string;
  priceTimeZone: string;
  overflowGroup: string;
  numRetries: number;
  fallbackGroups: unknown;
  deployments: Parameters<typeof mapDeployment>[0][];
  priceWindows: PriceWindowRow[];
}) {
  const extraNames = extraNamesOf(g.extraNames);
  return {
    alias: g.alias,
    enabled: g.enabled,
    vendor: g.vendor,
    displayName: g.displayName,
    autoRoutes: g.autoRoutes,
    variants: variantsOf(g.variants),
    extraNames,
    hiddenExtraNames: hiddenExtraNamesOf(g.hiddenExtraNames, extraNames),
    subscriptionDirect: g.subscriptionDirect,
    mergeSystemMessages: g.mergeSystemMessages,
    sessionAffinity: g.sessionAffinity,
    strategy: g.strategy,
    billingMode: g.billingMode,
    priceInput: money(g.priceInput),
    priceOutput: money(g.priceOutput),
    priceTimeZone: g.priceTimeZone,
    priceWindows: g.priceWindows.map(mapPriceWindow),
    overflowGroup: g.overflowGroup,
    numRetries: g.numRetries,
    fallbackGroups: asStringArray(g.fallbackGroups),
    endpoints: g.deployments.length,
    deployments: g.deployments.map(mapDeployment),
  };
}

async function listGroups() {
  const groups = await groupRows()
    .orderBy((group) => group.alias.asc())
    .all();
  return groups.map(mapGroup);
}

function contextWindowsOf(sources: ContextIndex, providerId: string, models: string[]): Record<string, ContextWindowView> {
  const windows: Record<string, ContextWindowView> = {};
  for (const model of new Set(models)) {
    const found = resolveContextWindow(sources, providerId, model);
    if (!found) continue;
    windows[model] = found.source === "borrowed" ? { tokens: found.tokens, from: found.from ?? "" } : { tokens: found.tokens };
  }
  return windows;
}

function routedCapabilities(discovered: unknown, routed: string[]): Record<string, CapabilityFlags> {
  const models = new Map(discoveredOf(discovered).map((model) => [model.id, model]));
  return Object.fromEntries([...new Set(routed)].map((id) => [id, reportedCapabilities(models.get(id) ?? {})]));
}

async function listProviders(routes: WindowRoute[]) {
  const rows = await db.orm.public.ProviderConnection.select("id", "name", "kind", "enabled", "baseUrl", "apiKey", "internal", "discovered")
    .orderBy((provider) => provider.name.asc())
    .all();
  const sources = contextIndex(rows, routes);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    enabled: row.enabled,
    baseUrl: row.baseUrl,
    hasApiKey: Boolean(row.apiKey),
    internal: row.internal,
    discovered: catalogPricesOf(row.discovered).map((item) => ({
      id: item.id,
      costInputPer1k: item.costInput,
      costOutputPer1k: item.costOutput,
      priceSource: item.priceSource,
    })),
    contextWindows: contextWindowsOf(sources, row.id, [
      ...discoveredOf(row.discovered).map((model) => model.id),
      ...routes.flatMap((route) => (route.providerId === row.id ? [route.model] : [])),
    ]),
    capabilities: routedCapabilities(
      row.discovered,
      routes.flatMap((route) => (route.providerId === row.id ? [route.model] : [])),
    ),
  }));
}

type ModelsPayload = {
  groups: Awaited<ReturnType<typeof listGroups>>;
  providers: Awaited<ReturnType<typeof listProviders>>;
};

function withoutPurchaseCosts(payload: ModelsPayload): ModelsPayload {
  return {
    groups: payload.groups.map((group) => ({
      ...group,
      deployments: group.deployments.map((deployment) => ({ ...deployment, costInput: 0, costOutput: 0 })),
    })),
    providers: payload.providers.map((provider) => ({ ...provider, discovered: [] })),
  };
}

async function payload(): Promise<ModelsPayload> {
  const groups = await listGroups();
  return { groups, providers: await listProviders(groups.flatMap((group) => group.deployments)) };
}

async function withCatalogPrices(deps: DeploymentInput[]): Promise<DeploymentInput[]> {
  const ids = [...new Set(deps.map((d) => d.providerId).filter((id): id is string => Boolean(id)))];
  if (!ids.length) return deps;
  const rows = await db.orm.public.ProviderConnection.where((provider) => provider.id.in(ids))
    .select("id", "discovered")
    .all();
  const byId = new Map(rows.map((row) => [row.id, catalogPricesOf(row.discovered)]));
  return deps.map((d) => {
    if (!d.providerId) return d;
    if (d.costInput > 0 || d.costOutput > 0) return d;
    if (d.id) return d;
    const hit = priceForUpstream(byId.get(d.providerId) ?? [], d.model);
    if (!hit) return d;
    return { ...d, costInput: hit.costInput, costOutput: hit.costOutput };
  });
}

function depFields(d: DeploymentInput) {
  return {
    kind: kindOf(d.kind),
    baseUrl: d.baseUrl.trim(),
    model: d.model.trim(),
    weight: Math.max(1, Math.trunc(d.weight) || 1),
    costInput: String(Number(d.costInput) || 0),
    costOutput: String(Number(d.costOutput) || 0),
    providerId: d.providerId || null,
  };
}

function depCreateData(groupAlias: string, d: DeploymentInput) {
  return { groupAlias, ...depFields(d) };
}

type StoredRoute = { id: string; kind: string; baseUrl: string; providerId: string | null };

async function routedDeployments(deps: DeploymentInput[], stored: StoredRoute[], canRouteProviders: boolean): Promise<DeploymentInput[]> {
  const ids = [...new Set(deps.flatMap((d) => (d.providerId ? [d.providerId] : [])))];
  const providers = ids.length
    ? await db.orm.public.ProviderConnection.where((provider) => provider.id.in(ids))
        .select("id", "kind", "baseUrl")
        .all()
    : [];
  const byId = new Map(providers.map((row) => [row.id, row]));
  return deps.map((d) => {
    const providerId = d.providerId || null;
    const kept = d.id ? stored.find((row) => row.id === d.id && row.providerId === providerId) : undefined;
    const requested = d.baseUrl.trim();
    const unchanged = kept !== undefined && sameBaseUrl(kept.baseUrl, requested);
    if (!providerId) return { ...d, baseUrl: unchanged ? kept.baseUrl : upstreamBaseUrl(requested) };
    const provider = byId.get(providerId);
    if (!provider) throw new Error("NOT_FOUND");
    const kind = kindOf(d.kind);
    const custom = requested && !sameBaseUrl(requested, provider.baseUrl) ? requested : "";
    const kindKept = kind === provider.kind || kept?.kind === kind;
    if (!canRouteProviders && !(kindKept && (!custom || unchanged))) throw new Error("PROVIDER_ROUTE_LOCKED");
    return { ...d, kind, baseUrl: !custom ? "" : unchanged ? kept.baseUrl : upstreamBaseUrl(custom) };
  });
}

function canRouteProviders(permissions: readonly Permission[]): boolean {
  return hasPerm(permissions, PERMISSIONS.PROVIDERS_MANAGE);
}

export async function loadModels() {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_READ);
  const canManage = hasPerm(session.permissions, PERMISSIONS.MODELS_MANAGE);
  const priced = canManage || hasPerm(session.permissions, PERMISSIONS.PRICING_READ);
  const models = await payload();
  return {
    ...(priced ? models : withoutPurchaseCosts(models)),
    canManage,
    canManageProviders: canManage && canRouteProviders(session.permissions),
  };
}

async function assertNotVariant(alias: string, excludeAlias?: string): Promise<void> {
  const parent = splitVariant(alias);
  if (!parent || parent.alias === excludeAlias) return;
  const base = await db.orm.public.ModelGroup.where({ alias: parent.alias }).select("variants").first();
  if (base && variantsOf(base.variants).includes(parent.variant)) throw new Error("ALIAS_EXISTS");
}

async function assertAliasUnnamed(alias: string, excludeAlias?: string): Promise<void> {
  const named = await db.orm.public.ModelGroup.where((group, { fns }) =>
    excludeAlias ? fns.and(group.alias.neq(excludeAlias), arrays.has(fns, group.extraNames, alias)) : arrays.has(fns, group.extraNames, alias),
  )
    .select("alias")
    .first();
  if (named) throw new Error("ALIAS_EXISTS");
}

async function extraNamesFor(alias: string, value: unknown, excludeAlias?: string, ownVariants?: readonly ModelVariant[]): Promise<string[]> {
  const names = extraNamesOf(value).filter((name) => name !== alias);
  if (names.length > MAX_EXTRA_NAMES || names.some((name) => extraNameProblem(name))) {
    throw new Error("EXTRA_NAME_INVALID");
  }
  if (!names.length) return names;
  const variantBases = names.flatMap((name) => {
    const split = splitVariant(name);
    return split ? [split] : [];
  });
  const [clash, bases] = await Promise.all([
    db.orm.public.ModelGroup.where((group, { fns }) =>
      fns.and(
        excludeAlias ? group.alias.notIn([alias, excludeAlias]) : group.alias.neq(alias),
        fns.or(group.alias.in(names), arrays.hasSome(fns, group.extraNames, names)),
      ),
    )
      .select("alias")
      .first(),
    variantBases.length
      ? db.orm.public.ModelGroup.where((group, { fns }) =>
          excludeAlias
            ? fns.and(group.alias.neq(excludeAlias), group.alias.in(variantBases.map((split) => split.alias)))
            : group.alias.in(variantBases.map((split) => split.alias)),
        )
          .select("alias", "variants")
          .all()
      : [],
  ]);
  const variantTaken = variantBases.some(
    (split) =>
      (ownVariants && split.alias === alias && ownVariants.includes(split.variant)) ||
      bases.some((base) => base.alias === split.alias && variantsOf(base.variants).includes(split.variant)),
  );
  if (clash || variantTaken) throw new Error("EXTRA_NAME_TAKEN");
  return names;
}

async function assertVariantsFree(alias: string, variants: ModelVariant[], excludeAlias?: string): Promise<void> {
  if (!variants.length) return;
  const names = variants.map((variant) => variantAlias(alias, variant));
  const taken = await db.orm.public.ModelGroup.where((group, { fns }) => {
    const match = fns.or(group.alias.in(names), arrays.hasSome(fns, group.extraNames, names));
    return excludeAlias ? fns.and(group.alias.neq(excludeAlias), match) : match;
  })
    .select("alias")
    .first();
  if (taken) throw new Error("VARIANT_TAKEN");
}

function replacedAliases(value: unknown, fromAlias: string, toAlias: string, exclude?: string): string[] | null {
  const list = asStringArray(value);
  let changed = false;
  const next: string[] = [];
  for (const item of list) {
    const mapped = modelAlias(item) === fromAlias ? toAlias : item;
    if (mapped !== item) changed = true;
    if (exclude && modelAlias(mapped) === exclude) {
      changed = true;
      continue;
    }
    if (!next.some((existing) => modelAlias(existing) === modelAlias(mapped))) {
      next.push(mapped);
    } else if (mapped !== item) {
      changed = true;
    }
  }
  return changed ? next : null;
}

function rewriteNestedModel(record: Record<string, unknown>, section: string, field: string, fromAlias: string, toAlias: string): boolean {
  const nested = record[section];
  if (!nested || typeof nested !== "object" || Array.isArray(nested)) return false;
  const obj = nested as Record<string, unknown>;
  if (typeof obj[field] !== "string" || modelAlias(obj[field]) !== fromAlias) return false;
  obj[field] = toAlias;
  return true;
}

function rewriteEnterpriseModels(raw: string, fromAlias: string, toAlias: string): string | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  let changed = false;
  const jev = record.catalog_jev;
  const legacyJev = Boolean(jev) && typeof jev === "object" && !isJevSource((jev as Record<string, unknown>).source);
  changed = rewriteNestedModel(record, "catalog_jev", legacyJev ? "model" : "alias", fromAlias, toAlias) || changed;
  changed = rewriteNestedModel(record, "cache_semantic", "model", fromAlias, toAlias) || changed;
  changed = rewriteNestedModel(record, "vector_stores", "embedding_model", fromAlias, toAlias) || changed;
  changed = rewriteNestedModel(record, "vector_stores", "ocr_model", fromAlias, toAlias) || changed;
  changed = rewriteNestedModel(record, "vector_stores", "rerank_model", fromAlias, toAlias) || changed;
  changed = rewriteNestedModel(record, "pii_detector", "model", fromAlias, toAlias) || changed;
  return changed ? JSON.stringify(record) : null;
}

async function rewriteAliasReferences(tx: Queryable, fromAlias: string, toAlias: string): Promise<void> {
  await tx.orm.public.ModelGroup.where((group, { fns }) => fns.and(group.overflowGroup.eq(fromAlias), group.alias.neq(toAlias))).updateAndCount({
    overflowGroup: toAlias,
  });
  const groups = await tx.orm.public.ModelGroup.select("alias", "fallbackGroups").all();
  for (const group of groups) {
    const next = replacedAliases(group.fallbackGroups, fromAlias, toAlias, group.alias);
    if (next) {
      await tx.orm.public.ModelGroup.where({ alias: group.alias }).update({ fallbackGroups: next });
    }
  }
  const keys = await tx.orm.public.VirtualKey.select("id", "models").all();
  for (const key of keys) {
    const next = replacedAliases(key.models, fromAlias, toAlias);
    if (next) {
      await tx.orm.public.VirtualKey.where({ id: key.id }).update({ models: next });
    }
  }
  const templates = await tx.orm.public.ModelTemplate.select("id", "models").all();
  for (const template of templates) {
    const next = replacedAliases(template.models, fromAlias, toAlias);
    if (next) {
      await tx.orm.public.ModelTemplate.where({ id: template.id }).update({ models: next });
    }
  }
  await tx.orm.public.CatalogEntry.where({ alias: fromAlias }).updateAndCount({ alias: toAlias });
  await tx.orm.public.PriceMarkup.where({ model: fromAlias }).updateAndCount({ model: toAlias });
  await tx.orm.public.MediaPrice.where({ alias: toAlias }).deleteAndCount();
  await tx.orm.public.MediaPrice.where({ alias: fromAlias }).updateAndCount({ alias: toAlias });
  await tx.orm.public.AccountRouting.where({ kickoffModel: fromAlias }).updateAndCount({ kickoffModel: toAlias });
  await tx.orm.public.VectorStore.where({ embeddingModel: fromAlias }).updateAndCount({ embeddingModel: toAlias });
  await tx.orm.public.VectorStore.where({ rerankModel: fromAlias }).updateAndCount({ rerankModel: toAlias });
  await tx.orm.public.VectorStore.where({ ocrModel: fromAlias }).updateAndCount({ ocrModel: toAlias });
  for (const key of [BUILDER_MODEL_KEY, BUILDER_JEV_MODEL_KEY]) {
    const setting = await tx.orm.public.Setting.where({ key }).first();
    if (setting && modelAlias(setting.value) === fromAlias) {
      await tx.orm.public.Setting.where({ key }).update({ value: toAlias });
    }
  }
  const enterprise = await tx.orm.public.Setting.where({ key: SETTING_ENTERPRISE }).first();
  if (enterprise) {
    const rewritten = rewriteEnterpriseModels(enterprise.value, fromAlias, toAlias);
    if (rewritten !== null) {
      await tx.orm.public.Setting.where({ key: SETTING_ENTERPRISE }).update({ value: rewritten });
    }
  }
}

export async function createModelGroup(input: {
  alias: string;
  enabled?: boolean;
  vendor?: string;
  displayName?: string;
  autoRoutes?: boolean | null;
  variants?: ModelVariant[];
  extraNames?: string[] | string;
  hiddenExtraNames?: string[] | string;
  subscriptionDirect?: boolean;
  mergeSystemMessages?: boolean;
  sessionAffinity?: boolean;
  strategy: string;
  billingMode?: string;
  priceInput?: number;
  priceOutput?: number;
  priceTimeZone?: string;
  priceWindows?: PriceWindow[];
  numRetries: number;
  overflowGroup: string;
  fallbackGroups: string[] | string;
  deployments?: DeploymentInput[];
}) {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const alias = modelAlias(input.alias);
  if (!alias) throw new Error("ALIAS_REQUIRED");
  if (isReservedAlias(alias)) throw new Error("ALIAS_RESERVED");
  const existing = await db.orm.public.ModelGroup.where({ alias }).select("alias").first();
  if (existing) throw new Error("ALIAS_EXISTS");
  await assertNotVariant(alias);
  await assertAliasUnnamed(alias);
  const variants = variantsOf(input.variants);
  await assertVariantsFree(alias, variants);
  const extraNames = await extraNamesFor(alias, input.extraNames);
  const hiddenExtraNames = hiddenExtraNamesOf(input.hiddenExtraNames, extraNames);
  const routes = await routedDeployments(
    (input.deployments ?? []).filter((d) => d.model.trim()),
    [],
    canRouteProviders(session.permissions),
  );
  const deployments = await withCatalogPrices(routes);
  const windows = priceWindowsOf(input.priceWindows) ?? [];
  await db.orm.public.ModelGroup.create({
    alias,
    enabled: input.enabled ?? true,
    vendor: labelOf(input.vendor, "", VENDOR_MAX).toLowerCase(),
    displayName: labelOf(input.displayName, "", DISPLAY_NAME_MAX),
    autoRoutes: input.autoRoutes ?? null,
    variants,
    extraNames,
    hiddenExtraNames,
    subscriptionDirect: input.subscriptionDirect ?? false,
    mergeSystemMessages: input.mergeSystemMessages ?? false,
    sessionAffinity: input.sessionAffinity ?? false,
    strategy: strategyOf(input.strategy),
    billingMode: billingModeOf(input.billingMode),
    priceInput: String(priceOf(input.priceInput, 0)),
    priceOutput: String(priceOf(input.priceOutput, 0)),
    priceTimeZone: timeZoneOf(input.priceTimeZone, "UTC"),
    numRetries: Math.max(0, Math.trunc(input.numRetries) || 0),
    overflowGroup: modelAlias(input.overflowGroup),
    fallbackGroups: fallbacksOf(input.fallbackGroups),
    ...(windows.length ? { priceWindows: (relation) => relation.create(windows) } : {}),
    ...(deployments.length ? { deployments: (relation) => relation.create(deployments.map((d) => depFields(d))) } : {}),
  });
  const row = await findGroup(alias);
  if (!row) throw new Error("NOT_FOUND");
  forgetModelNames();
  forgetMediaCatalog();
  await writeAudit({
    actor: session.user.id,
    action: "model.create",
    objectType: "model",
    objectId: row.alias,
    after: groupAudit(row),
  });
  return mapGroup(row);
}

export async function updateModelGroup(input: {
  alias: string;
  newAlias?: string;
  keepOldName?: boolean;
  enabled?: boolean;
  vendor?: string;
  displayName?: string;
  autoRoutes?: boolean | null;
  variants?: ModelVariant[];
  extraNames?: string[] | string;
  hiddenExtraNames?: string[] | string;
  subscriptionDirect?: boolean;
  mergeSystemMessages?: boolean;
  sessionAffinity?: boolean;
  strategy: string;
  billingMode?: string;
  priceInput?: number;
  priceOutput?: number;
  priceTimeZone?: string;
  priceWindows?: PriceWindow[];
  numRetries: number;
  overflowGroup: string;
  fallbackGroups: string[] | string;
  deployments?: DeploymentInput[];
}) {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const alias = modelAlias(input.alias);
  const existing = await findGroup(alias);
  if (!existing) throw new Error("NOT_FOUND");
  const targetAlias = input.newAlias === undefined ? alias : modelAlias(input.newAlias);
  const renaming = targetAlias !== alias;
  const windows = priceWindowsOf(input.priceWindows);
  const known = variantsOf(existing.variants);
  const variants = input.variants === undefined ? known : variantsOf(input.variants);
  if (renaming) {
    if (!targetAlias) throw new Error("ALIAS_REQUIRED");
    if (isReservedAlias(targetAlias)) throw new Error("ALIAS_RESERVED");
    const taken = await db.orm.public.ModelGroup.where({ alias: targetAlias }).select("alias").first();
    if (taken) throw new Error("ALIAS_EXISTS");
    await assertNotVariant(targetAlias, alias);
    await assertAliasUnnamed(targetAlias, alias);
    await assertVariantsFree(targetAlias, variants, alias);
  } else {
    await assertVariantsFree(
      alias,
      variants.filter((variant) => !known.includes(variant)),
    );
  }
  const extraNames = renaming
    ? await extraNamesFor(
        targetAlias,
        input.keepOldName === false
          ? input.extraNames === undefined
            ? extraNamesOf(existing.extraNames)
            : input.extraNames
          : [...(input.extraNames === undefined ? extraNamesOf(existing.extraNames) : extraNamesOf(input.extraNames)), alias],
        alias,
        variants,
      )
    : input.extraNames === undefined
      ? extraNamesOf(existing.extraNames)
      : await extraNamesFor(alias, input.extraNames, undefined, variants);
  const hiddenExtraNames = hiddenExtraNamesOf(
    input.hiddenExtraNames === undefined ? existing.hiddenExtraNames : input.hiddenExtraNames,
    extraNames,
  );
  const routes = input.deployments
    ? await routedDeployments(input.deployments, existing.deployments, canRouteProviders(session.permissions))
    : undefined;
  const priced = routes ? await withCatalogPrices(routes) : undefined;
  const rawOverflow = modelAlias(input.overflowGroup);
  const overflowGroup = rawOverflow === targetAlias || (renaming && rawOverflow === alias) ? "" : rawOverflow;
  const fallbackGroups = fallbacksOf(input.fallbackGroups).filter((name) => name !== targetAlias && (!renaming || name !== alias));
  const groupData = {
    enabled: input.enabled ?? existing.enabled,
    vendor: labelOf(input.vendor, existing.vendor, VENDOR_MAX).toLowerCase(),
    displayName: labelOf(input.displayName, existing.displayName, DISPLAY_NAME_MAX),
    autoRoutes: input.autoRoutes === undefined ? existing.autoRoutes : input.autoRoutes,
    variants,
    extraNames,
    hiddenExtraNames,
    subscriptionDirect: input.subscriptionDirect ?? existing.subscriptionDirect,
    mergeSystemMessages: input.mergeSystemMessages ?? existing.mergeSystemMessages,
    sessionAffinity: input.sessionAffinity ?? existing.sessionAffinity,
    strategy: strategyOf(input.strategy, existing.strategy),
    billingMode: billingModeOf(input.billingMode, existing.billingMode),
    priceInput: String(priceOf(input.priceInput, money(existing.priceInput))),
    priceOutput: String(priceOf(input.priceOutput, money(existing.priceOutput))),
    priceTimeZone: timeZoneOf(input.priceTimeZone, existing.priceTimeZone),
    numRetries: Math.max(0, Math.trunc(input.numRetries) || 0),
    overflowGroup,
    fallbackGroups,
  };
  await db.transaction(async (tx) => {
    if (renaming) {
      await tx.orm.public.ModelGroup.create({ alias: targetAlias, ...groupData });
      await tx.orm.public.Deployment.where({ groupAlias: alias }).updateAndCount({ groupAlias: targetAlias });
      if (windows) {
        await tx.orm.public.ModelPriceWindow.where({ groupAlias: alias }).deleteAndCount();
        if (windows.length) {
          await tx.orm.public.ModelPriceWindow.createAndCount(windows.map((window) => ({ groupAlias: targetAlias, ...window })));
        }
      } else {
        await tx.orm.public.ModelPriceWindow.where({ groupAlias: alias }).updateAndCount({ groupAlias: targetAlias });
      }
      const deleted = await tx.orm.public.ModelGroup.where({ alias }).delete();
      if (!deleted) throw new Error("NOT_FOUND");
      await rewriteAliasReferences(tx, alias, targetAlias);
    } else {
      const updated = await tx.orm.public.ModelGroup.where({ alias }).update(groupData);
      if (!updated) throw new Error("NOT_FOUND");
      if (windows) {
        await tx.orm.public.ModelPriceWindow.where({ groupAlias: alias }).deleteAndCount();
        if (windows.length) {
          await tx.orm.public.ModelPriceWindow.createAndCount(windows.map((window) => ({ groupAlias: alias, ...window })));
        }
      }
    }
    if (priced) {
      const keep = [...new Set(priced.map((d) => d.id).filter((id): id is string => Boolean(id)))];
      const stored = tx.orm.public.Deployment.where({ groupAlias: targetAlias });
      await (keep.length ? stored.where((route) => route.id.notIn(keep)) : stored).deleteAndCount();
      for (const d of priced) {
        const data = depCreateData(targetAlias, d);
        if (d.id && existing.deployments.some((x) => x.id === d.id)) {
          const changed = await tx.orm.public.Deployment.where({ id: d.id }).update({
            kind: data.kind,
            baseUrl: data.baseUrl,
            model: data.model,
            weight: data.weight,
            costInput: data.costInput,
            costOutput: data.costOutput,
            providerId: data.providerId,
          });
          if (!changed) throw new Error("NOT_FOUND");
        } else {
          await tx.orm.public.Deployment.create(data);
        }
      }
    }
  });
  const after = await findGroup(targetAlias);
  forgetModelNames();
  forgetMediaCatalog();
  if (renaming) {
    forgetAccountPolicies();
    forgetDeploymentPins();
    forgetMediaPrices();
  }
  await writeAudit({
    actor: session.user.id,
    action: renaming ? "model.rename" : "model.update",
    objectType: "model",
    objectId: targetAlias,
    before: groupAudit(existing),
    after: after ? groupAudit(after) : undefined,
  });
  if (!after) throw new Error("NOT_FOUND");
  return mapGroup(after);
}

export async function setModelGroupEnabled(input: { alias: string; enabled: boolean }) {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const alias = modelAlias(input.alias);
  const existing = await findGroup(alias);
  if (!existing) throw new Error("NOT_FOUND");
  const updated = await db.orm.public.ModelGroup.where({ alias }).update({ enabled: input.enabled });
  const row = updated ? await findGroup(alias) : null;
  if (!row) throw new Error("NOT_FOUND");
  forgetModelNames();
  forgetMediaCatalog();
  await writeAudit({
    actor: session.user.id,
    action: input.enabled ? "model.enable" : "model.disable",
    objectType: "model",
    objectId: alias,
    before: groupAudit(existing),
    after: groupAudit(row),
  });
  return mapGroup(row);
}

export async function removeModelGroups(tx: Queryable, actor: string, aliases: string[]): Promise<string[]> {
  if (!aliases.length) return [];
  const rows = await groupRows(tx)
    .where((group) => group.alias.in(aliases))
    .all();
  const deleted = await tx.orm.public.ModelGroup.where((group) => group.alias.in(aliases))
    .select("alias")
    .deleteAll();
  if (!deleted.length) return [];
  const gone = new Set(deleted.map((group) => group.alias));
  await tx.orm.public.MediaPrice.where((price) => price.alias.in([...gone])).deleteAndCount();
  await writeAudits(
    rows
      .filter((row) => gone.has(row.alias))
      .map((row) => ({ actor, action: "model.delete", objectType: "model", objectId: row.alias, before: groupAudit(row) })),
    tx,
  );
  return aliases.filter((alias) => gone.has(alias));
}

export function forgetRemovedGroups(): void {
  forgetModelNames();
  forgetMediaCatalog();
  forgetMediaPrices();
}

export async function deleteModelGroup(alias: string) {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const id = modelAlias(alias);
  if (!id) throw new Error("MISSING_ID");
  const removed = await db.transaction((tx) => removeModelGroups(tx, session.user.id, [id]));
  if (!removed.length) throw new Error("NOT_FOUND");
  forgetRemovedGroups();
  return { alias: id };
}
