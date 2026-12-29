import "server-only";
import { PERMISSIONS } from "@/lib/auth/permissions";
import db from "@/lib/db/prisma";
import { env } from "@/lib/env";
import { fireAlert } from "@/lib/alerts/notify";
import { antigravityModels } from "@/lib/gateway/upstreams/antigravity";
import { fetchAvailableModels } from "@/lib/gateway/upstreams/antigravity-api";
import { devinModelsReply } from "@/lib/gateway/upstreams/devin-api";
import { fetchGeminiModels, fetchVertexModels } from "@/lib/gateway/upstreams/google-models";
import { museModels } from "@/lib/gateway/upstreams/muse";
import { OPENROUTER_OUTPUT_MODALITIES, speaksOpenRouter } from "@/lib/gateway/upstreams/openrouter-media";
import { OPENROUTER_MEDIA_LISTINGS, openRouterMediaModels } from "@/lib/gateway/upstreams/openrouter-models";
import { reportedCapabilityFields } from "@/lib/gateway/upstreams/provider-capabilities";
import { isSignInKind, PROVIDER_CATALOG, speaksMuse } from "@/lib/gateway/upstreams/provider-kinds";
import { CLAUDE_OAUTH_BETAS } from "@/lib/gateway/upstreams/claude";
import { ANTHROPIC_VERSION_2023, ANTHROPIC_VERSION_HEADER } from "@/lib/gateway/protocols/anthropic-version";
import { CODEX_CLIENT_VERSION, codexModelFacts } from "@/lib/gateway/upstreams/codex";
import { asArray, asRecord, asString, asStringArray } from "@/lib/gateway/core";
import { providerAuth } from "@/lib/gateway/upstreams/credentials";
import { GateError } from "@/lib/gateway/errors";
import { readJsonOr } from "@/lib/utils/json";
import { discoveredOf, parsePricing, reportedContext, reportedModalities, reportedVoices } from "@/lib/gateway/upstreams/provider-prices";
import { errorFields } from "@/lib/logging/format";
import { outboundBlocked } from "@/lib/http/outbound-guard";
import { logger } from "@/lib/logging/logger";
import { modelRole } from "@/lib/models/model-role";
import { money } from "@/lib/utils/money";
import type { JsonValue } from "@/lib/db/types";
import type { JsonMap } from "@/types/gateway";
import type { ModelMedia } from "@/types/model-capabilities";
import type {
  ProviderSyncRecord,
  DiscoveredDiff,
  DiscoveredModel,
  ModelPrice,
  RepricedModel,
  SystemOneModel,
  UpstreamAuth,
} from "@/types/providers";

const ALERT_LIST_LIMIT = 10;
const PRICE_EPSILON = 1e-9;

type ModelListing = "models" | "embeddings" | (typeof OPENROUTER_MEDIA_LISTINGS)[number]["listing"];

const UNCHANGED: DiscoveredDiff = { added: [], removed: [], repriced: [], changed: false };

function modelsUrl(kind: string, base: string, listing: ModelListing): string {
  let b = base.trim().replace(/\/$/, "");
  if (!b) {
    b = (PROVIDER_CATALOG.find((k) => k.kind === kind)?.default_base_url ?? "").replace(/\/$/, "");
  }
  if (!b) throw new Error("BASE_URL_REQUIRED");
  if (kind === "codex") return `${b}/models?client_version=${CODEX_CLIENT_VERSION}`;
  if (!b.endsWith("/models")) b += b.endsWith("/v1") ? "/models" : "/v1/models";
  if (listing !== "models") return b.replace(/\/models$/, `/${listing}/models`);
  return speaksOpenRouter(kind) ? `${b}?output_modalities=${OPENROUTER_OUTPUT_MODALITIES.join(",")}` : b;
}

async function fetchAntigravityModels(auth: UpstreamAuth): Promise<DiscoveredModel[]> {
  const { status, json } = await fetchAvailableModels(auth);
  if (status === 401 || status === 403) throw new Error("UPSTREAM_AUTH");
  if (status < 200 || status >= 300) throw new Error("UPSTREAM_FAILED");
  return antigravityModels(json);
}

export function withMuseWindows(listed: DiscoveredModel[]): DiscoveredModel[] {
  const known = new Map(museModels().map((model) => [model.id, model.contextLength]));
  return listed.map((model) => (model.contextLength > 0 ? model : { ...model, contextLength: known.get(model.id) ?? 0 }));
}

async function fetchMuseModels(kind: string, baseUrl: string, auth: UpstreamAuth): Promise<DiscoveredModel[]> {
  try {
    const listed = await fetchProviderModels(kind, baseUrl, auth.key, auth.headers);
    return listed.length ? withMuseWindows(listed) : museModels();
  } catch (error) {
    if (error instanceof Error && error.message === "UPSTREAM_AUTH") throw error;
    return museModels();
  }
}

async function fetchDevinModels(auth: UpstreamAuth): Promise<DiscoveredModel[]> {
  const { status, models } = await devinModelsReply(auth.key);
  if (status === 401 || status === 403) throw new Error("UPSTREAM_AUTH");
  if (status < 200 || status >= 300) throw new Error("UPSTREAM_FAILED");
  return models;
}

function providerBase(row: ProviderSyncRecord): string {
  return row.baseUrl.trim() || PROVIDER_CATALOG.find((spec) => spec.kind === row.kind)?.default_base_url || "";
}

async function fetchConnectionModels(row: ProviderSyncRecord, auth: UpstreamAuth): Promise<DiscoveredModel[]> {
  if (row.kind === "antigravity") return fetchAntigravityModels(auth);
  if (row.kind === "devin") return fetchDevinModels(auth);
  if (row.kind === "gemini") return fetchGeminiModels(providerBase(row), auth);
  if (row.kind === "vertex") {
    return fetchVertexModels(providerBase(row), auth, new Set(discoveredOf(row.discovered).map((model) => model.id)));
  }
  if (speaksMuse(row.kind)) return fetchMuseModels(row.kind, row.baseUrl, auth);
  if (speaksOpenRouter(row.kind)) return fetchOpenRouterModels(row, auth);
  return fetchProviderModels(row.kind, row.baseUrl, auth.key, auth.headers);
}

async function fetchOpenRouterModels(row: ProviderSyncRecord, auth: UpstreamAuth): Promise<DiscoveredModel[]> {
  const listed = await fetchProviderModels(row.kind, row.baseUrl, auth.key, auth.headers);
  const known = new Set(listed.map((model) => model.id));
  const [embeddings, detailed] = await Promise.all([
    fetchProviderModels(row.kind, row.baseUrl, auth.key, auth.headers, "embeddings").catch((error: unknown) => {
      logger.warn("provider.embedding_models_failed", { provider: row.id, kind: row.kind, ...errorFields(error) });
      return discoveredOf(row.discovered).filter((model) => modelRole([model.id, model.name]) === "embedding");
    }),
    withMediaDetails(row, auth, listed),
  ]);
  return [...detailed, ...embeddings.filter((model) => !known.has(model.id))];
}

async function mediaDetails(
  row: ProviderSyncRecord,
  auth: UpstreamAuth,
  listing: ModelListing,
): Promise<ReadonlyMap<string, ModelMedia | null | undefined>> {
  try {
    const { items } = await requestModels(row.kind, row.baseUrl, auth.key, auth.headers, listing);
    const found = openRouterMediaModels(items);
    if (found.size) return found;
    logger.warn("provider.media_models_empty", { provider: row.id, kind: row.kind, listing });
  } catch (error) {
    logger.warn("provider.media_models_failed", { provider: row.id, kind: row.kind, listing, ...errorFields(error) });
  }
  return new Map(discoveredOf(row.discovered).map((model) => [model.id, model.media]));
}

async function withMediaDetails(row: ProviderSyncRecord, auth: UpstreamAuth, listed: DiscoveredModel[]): Promise<DiscoveredModel[]> {
  const offered = OPENROUTER_MEDIA_LISTINGS.filter(({ output }) => listed.some((model) => model.outputModalities?.includes(output)));
  const details = await Promise.all(
    offered.map(async ({ output, listing }) => ({ output: output as string, models: await mediaDetails(row, auth, listing) })),
  );
  return listed.map((model) => {
    const media = details
      .filter(({ output }) => model.outputModalities?.includes(output))
      .map(({ models }) => models.get(model.id))
      .find(Boolean);
    return media ? { ...model, media } : model;
  });
}

function systemOneModel(kind: string, model: Record<string, unknown>, nativeList: boolean): SystemOneModel | null {
  const outputs = asStringArray(asRecord(model.architecture)?.output_modalities ?? model.output_modalities);
  const native = nativeList && typeof model.name === "string" && typeof model.release_date === "string";
  if (kind !== "typesafe" && !native && !outputs.includes("decisions")) return null;
  const created = typeof model.created === "number" ? new Date(model.created * 1000) : null;
  const releaseDate = asString(model.release_date) || (created?.toJSON() ?? "").slice(0, 10);
  return { releaseDate, text: outputs.includes("text") };
}

async function requestModels(
  kind: string,
  baseUrl: string,
  apiKey: string,
  authHeaders: Record<string, string>,
  listing: ModelListing,
): Promise<{ items: JsonMap[]; native: boolean }> {
  const url = modelsUrl(kind, baseUrl, listing);
  const headers: Record<string, string> = { ...authHeaders, Accept: "application/json" };
  if (apiKey) {
    if (kind === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers[ANTHROPIC_VERSION_HEADER] = ANTHROPIC_VERSION_2023;
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }
  }
  if (kind === "claude") headers["anthropic-beta"] = CLAUDE_OAUTH_BETAS.join(",");
  if (speaksOpenRouter(kind)) {
    headers["HTTP-Referer"] = env.NEXT_PUBLIC_APP_URL;
    headers["X-Title"] = "LLM Hub";
  }
  const resp = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(30_000),
  }).catch((error: unknown) => {
    throw new Error(outboundBlocked(error) ? "UPSTREAM_URL_BLOCKED" : "UPSTREAM_FAILED");
  });
  const json = await readJsonOr(resp, {});
  if (!resp.ok) {
    throw new Error(resp.status === 401 || resp.status === 403 ? "UPSTREAM_AUTH" : "UPSTREAM_FAILED");
  }
  const rec = asRecord(json);
  const list = rec && (Array.isArray(rec.data) ? rec.data : rec.models);
  const items = asArray(list)
    .map(asRecord)
    .filter((item) => item !== null);
  return { items, native: list === rec?.models };
}

export async function fetchProviderModels(
  kind: string,
  baseUrl: string,
  apiKey: string,
  authHeaders: Record<string, string> = {},
  listing: "models" | "embeddings" = "models",
): Promise<DiscoveredModel[]> {
  const { items, native } = await requestModels(kind, baseUrl, apiKey, authHeaders, listing);
  const out: DiscoveredModel[] = [];
  for (const m of items) {
    const id = asString(m.id) || asString(m.slug) || asString(m.name);
    if (!id || (kind === "codex" && m.visibility !== undefined && m.visibility !== "list")) continue;
    const pricing = parsePricing(m.pricing);
    const systemOne = systemOneModel(kind, m, native);
    out.push({
      id,
      name: asString(m.display_name) || asString(m.name) || id,
      ownedBy: asString(m.owned_by) || kind,
      contextLength: reportedContext(m),
      costInputPer1k: pricing?.in ?? 0,
      costOutputPer1k: pricing?.out ?? 0,
      priceSource: pricing ? "provider" : "none",
      ...(systemOne ? { systemOne } : {}),
      ...(kind === "codex" ? codexModelFacts(m) : {}),
      ...reportedModalities(m),
      ...reportedVoices(m),
      ...reportedCapabilityFields(m),
    });
  }
  return out;
}

export function diffDiscovered(before: DiscoveredModel[], after: DiscoveredModel[]): DiscoveredDiff {
  const prev = new Map(before.map((m) => [m.id, m]));
  const next = new Map(after.map((m) => [m.id, m]));
  const added = [...next.keys()].filter((id) => !prev.has(id)).sort();
  const removed = [...prev.keys()].filter((id) => !next.has(id)).sort();
  const repriced: RepricedModel[] = [];
  let edited = before.length !== after.length;
  for (const [id, model] of next) {
    const old = prev.get(id);
    if (!old) continue;
    if (JSON.stringify(old) !== JSON.stringify(model)) edited = true;
    if (old.costInputPer1k === model.costInputPer1k && old.costOutputPer1k === model.costOutputPer1k) {
      continue;
    }
    repriced.push({
      id,
      from: { in: old.costInputPer1k, out: old.costOutputPer1k },
      to: { in: model.costInputPer1k, out: model.costOutputPer1k },
    });
  }
  repriced.sort((a, b) => a.id.localeCompare(b.id));
  return {
    added,
    removed,
    repriced,
    changed: edited || added.length > 0 || removed.length > 0,
  };
}

function samePrice(route: { costInput: string | number; costOutput: string | number }, price: ModelPrice) {
  return Math.abs(money(route.costInput) - price.in) < PRICE_EPSILON && Math.abs(money(route.costOutput) - price.out) < PRICE_EPSILON;
}

export function followingRoutes<T extends { id: string; model: string; costInput: string | number; costOutput: string | number }>(
  routes: T[],
  repriced: RepricedModel[],
): { id: string; model: string; to: ModelPrice }[] {
  const byModel = new Map(repriced.map((row) => [row.id, row]));
  return routes.flatMap((route) => {
    const change = byModel.get(route.model);
    if (!change || (change.to.in === 0 && change.to.out === 0) || !samePrice(route, change.from)) return [];
    return [{ id: route.id, model: route.model, to: change.to }];
  });
}

function preview(ids: string[]): string {
  const head = ids.slice(0, ALERT_LIST_LIMIT).join(", ");
  const rest = ids.length - ALERT_LIST_LIMIT;
  return rest > 0 ? `${head} +${rest} more` : head;
}

function alertMessage(name: string, diff: DiscoveredDiff, groups: string[]): string {
  const parts = [`provider ${name}: ${diff.added.length} added, ${diff.removed.length} removed`];
  if (diff.added.length) parts.push(`added ${preview(diff.added)}`);
  if (diff.removed.length) parts.push(`removed ${preview(diff.removed)}`);
  if (groups.length) parts.push(`model groups still routing to removed models: ${preview(groups)}`);
  return parts.join("; ");
}

async function sharedThroughConnect(row: ProviderSyncRecord): Promise<boolean> {
  if (!isSignInKind(row.kind) && row.apiKey) return false;
  return (await db.orm.public.ConnectAccount.where({ providerId: row.id }).select("providerId").first()) !== null;
}

export async function refreshProviderModels(
  row: ProviderSyncRecord,
  actor: string,
): Promise<{ provider: ProviderSyncRecord; diff: DiscoveredDiff }> {
  if (await sharedThroughConnect(row)) return { provider: row, diff: UNCHANGED };
  const auth = await providerAuth(row).catch((error: unknown) => {
    if (!(error instanceof GateError)) throw error;
    if (isSignInKind(row.kind)) throw new Error("SIGN_IN_EXPIRED", { cause: error });
    throw new Error(error.code === "no_provider_key" ? "UPSTREAM_AUTH" : "UPSTREAM_FAILED", { cause: error });
  });
  return storeProviderModels(row, await fetchConnectionModels(row, auth), actor);
}

export async function storeProviderModels(
  row: ProviderSyncRecord,
  models: DiscoveredModel[],
  actor: string,
  options: { allowEmpty?: boolean } = {},
): Promise<{ provider: ProviderSyncRecord; diff: DiscoveredDiff }> {
  const before = discoveredOf(row.discovered);
  if (models.length === 0 && before.length > 0 && !options.allowEmpty) throw new Error("UPSTREAM_EMPTY");
  const diff = diffDiscovered(before, models);
  if (!diff.changed) return { provider: row, diff };

  const baseline = before.length === 0;
  const notable = diff.added.length + diff.removed.length + diff.repriced.length > 0;
  let groups: string[] = [];
  let repricedRoutes = 0;
  const stored = await db.transaction(async (tx) => {
    const updated = await tx.orm.public.ProviderConnection.where({ id: row.id, updatedAt: row.updatedAt }).update({
      discovered: models as JsonValue,
    });
    if (!updated) return null;
    if (baseline) {
      await tx.orm.public.GatewayAuditLog.create({
        actor,
        action: "provider.models_discovered",
        objectType: "provider",
        objectId: row.id,
        afterJson: JSON.stringify({ name: row.name, kind: row.kind, count: models.length }),
      });
      return updated;
    }
    if (!notable) return updated;
    const affected = diff.removed.length
      ? await tx.orm.public.Deployment.where({ providerId: row.id })
          .where((route) => route.model.in(diff.removed))
          .select("id", "groupAlias", "model")
          .all()
      : [];
    groups = [...new Set(affected.map((d) => d.groupAlias))].sort();
    const priced = diff.repriced.length
      ? await tx.orm.public.Deployment.where({ providerId: row.id })
          .where((route) => route.model.in(diff.repriced.map((item) => item.id)))
          .select("id", "groupAlias", "model", "costInput", "costOutput")
          .all()
      : [];
    const following = followingRoutes(priced, diff.repriced);
    for (const route of following) {
      await tx.orm.public.Deployment.where({ id: route.id }).update({
        costInput: String(route.to.in),
        costOutput: String(route.to.out),
      });
    }
    repricedRoutes = following.length;
    await tx.orm.public.GatewayAuditLog.create({
      actor,
      action: "provider.models_changed",
      objectType: "provider",
      objectId: row.id,
      afterJson: JSON.stringify({
        name: row.name,
        kind: row.kind,
        added: diff.added,
        removed: diff.removed,
        repriced: diff.repriced,
        repricedRoutes: following.map((route) => route.id),
        affected: affected.map((d) => ({
          deployment: d.id,
          group: d.groupAlias,
          model: d.model,
        })),
      }),
    });
    return updated;
  });
  if (!stored) {
    const current = await db.orm.public.ProviderConnection.where({ id: row.id }).first();
    if (!current) throw new Error("NOT_FOUND");
    return { provider: current, diff: UNCHANGED };
  }
  const provider: ProviderSyncRecord = stored;

  if (!baseline && notable) {
    logger.info("model_sync.changed", {
      provider: row.id,
      kind: row.kind,
      added: diff.added.length,
      removed: diff.removed.length,
      repriced: diff.repriced.length,
      repricedRoutes,
      affectedGroups: groups.length,
    });
  }
  if (!baseline && (diff.added.length || diff.removed.length)) {
    await fireAlert("provider_models_changed", alertMessage(row.name, diff, groups), {
      type: "models_changed",
      params: { provider: row.name, added: diff.added.length, removed: diff.removed.length },
      target: { kind: "models", id: "" },
      audience: { kind: "permission", permission: PERMISSIONS.MODELS_READ, orgId: null, platformOnly: true },
      dedupeKey: `models_changed:${row.id}:${Date.now()}`,
    });
  }
  return { provider, diff };
}
