import "server-only";
import { createHash } from "node:crypto";
import db from "@/lib/db/prisma";
import { API_PREFIX } from "@/lib/gateway/api-paths";
import { modelAlias } from "@/lib/gateway/catalog/model-alias";
import { mediaSpecFor } from "@/lib/gateway/media/media-models";
import { operatorPriceMap } from "@/lib/gateway/media/media-price-cache";
import { MEDIA_ROUTES } from "@/lib/gateway/media/media-routes";
import { PROVIDER_CATALOG } from "@/lib/gateway/upstreams/provider-kinds";
import { discoveredOf } from "@/lib/gateway/upstreams/provider-prices";
import { outputModality, plainOutputs } from "@/lib/models/capabilities";
import { modelRole } from "@/lib/models/model-role";
import type { DiscoveredModel } from "@/types/providers";
import type {
  MediaCapabilities,
  MediaCatalog,
  MediaCatalogModel,
  MediaCatalogProvider,
  MediaCatalogRoute,
  MediaIndexedBy,
  MediaModality,
  MediaModelSpec,
  MediaOperation,
  MediaRate,
} from "@/types/media";

export type { MediaCatalog, MediaCatalogModel, MediaCatalogRoute } from "@/types/media";

export const MEDIA_CATALOG_TTL_MS = 30_000;

const REVISION_LENGTH = 12;

type CatalogRoute = { kind: string; model: string; providerId: string | null };
type CatalogGroup = { alias: string; vendor: string; displayName: string; enabled: boolean; deployments: CatalogRoute[] };
type CatalogProvider = { id: string; name: string; kind: string };
type Classified = {
  modality: MediaModality;
  operations: MediaOperation[];
  indexedBy: MediaIndexedBy;
  capabilities: MediaCapabilities;
  spec: MediaModelSpec | null;
};

let cached: { catalog: MediaCatalog; loadedAt: number } | null = null;

function emptyCapabilities(inputs: string[], outputs: string[]): MediaCapabilities {
  return {
    inputs,
    outputs,
    sizes: [],
    qualities: [],
    formats: [],
    voices: [],
    durations: [],
    resolutions: [],
    maxImages: null,
    maxInputCharacters: null,
    streaming: false,
  };
}

function providerCapabilities(model: DiscoveredModel, inputs: string[], outputs: string[]): MediaCapabilities {
  const { media = {}, voices = [] } = model;
  return {
    ...emptyCapabilities(inputs, plainOutputs(outputs)),
    voices,
    sizes: media.sizes ?? [],
    qualities: media.qualities ?? [],
    formats: media.formats ?? [],
    durations: media.durations ?? [],
    resolutions: media.resolutions ?? [],
    maxImages: media.maxImages ?? null,
    streaming: media.streaming ?? false,
    ...(media.aspectRatios ? { aspectRatios: media.aspectRatios } : {}),
    ...(media.frames ? { frames: media.frames } : {}),
    ...(media.sound === undefined ? {} : { sound: media.sound }),
  };
}

function discoveredFor(models: readonly DiscoveredModel[], upstream: string): DiscoveredModel | null {
  const wanted = upstream.trim();
  if (!wanted) return null;
  return models.find((model) => model.id === wanted) ?? models.find((model) => model.id.endsWith(`/${wanted}`)) ?? null;
}

function providerOperations(modality: MediaModality, inputs: string[], outputs: string[]): MediaOperation[] {
  if (modality === "image") {
    if (!inputs.includes("image")) return ["image.generation"];
    return inputs.includes("text") ? ["image.generation", "image.edit"] : ["image.edit"];
  }
  if (modality === "video") return ["video.generation"];
  return outputs.includes("transcription") ? ["audio.transcription"] : ["audio.speech"];
}

function byProvider(group: CatalogGroup, discovered: ReadonlyMap<string, DiscoveredModel[]>): Classified | null {
  for (const route of group.deployments) {
    const model = route.providerId ? discoveredFor(discovered.get(route.providerId) ?? [], route.model) : null;
    const outputs = model?.outputModalities ?? [];
    const modality = outputModality(outputs);
    if (!model || !modality) continue;
    const inputs = model.inputModalities ?? ["text"];
    return {
      modality,
      operations: providerOperations(modality, inputs, outputs),
      indexedBy: "provider",
      capabilities: providerCapabilities(model, inputs, outputs),
      spec: null,
    };
  }
  return null;
}

function nameGuess(names: string[]): { modality: MediaModality; operations: MediaOperation[]; inputs: string[]; outputs: string[] } {
  const folded = names.join(" ").toLowerCase();
  if (/whisper/.test(folded)) {
    return { modality: "audio", operations: ["audio.transcription", "audio.translation"], inputs: ["audio"], outputs: ["text"] };
  }
  if (/transcri/.test(folded)) return { modality: "audio", operations: ["audio.transcription"], inputs: ["audio"], outputs: ["text"] };
  if (/(?:^|[^a-z])tts(?:[^a-z]|$)/.test(folded)) {
    return { modality: "audio", operations: ["audio.speech"], inputs: ["text"], outputs: ["audio"] };
  }
  return { modality: "image", operations: ["image.generation"], inputs: ["text"], outputs: ["image"] };
}

function classify(group: CatalogGroup, discovered: ReadonlyMap<string, DiscoveredModel[]>): Classified | null {
  const names = [...group.deployments.map((route) => route.model), group.alias].filter(Boolean);
  const spec = mediaSpecFor(names);
  if (spec) {
    return {
      modality: spec.modality,
      operations: [...spec.operations],
      indexedBy: "registry",
      capabilities: spec.capabilities,
      spec,
    };
  }
  const provided = byProvider(group, discovered);
  if (provided) return provided;
  if (modelRole([group.alias, ...group.deployments.map((route) => route.model)]) !== "media") return null;
  const guess = nameGuess(names);
  return {
    modality: guess.modality,
    operations: guess.operations,
    indexedBy: "name",
    capabilities: emptyCapabilities(guess.inputs, guess.outputs),
    spec: null,
  };
}

function kindName(kind: string): string {
  return PROVIDER_CATALOG.find((spec) => spec.kind === kind)?.name ?? kind;
}

function providersOf(group: CatalogGroup, providers: ReadonlyMap<string, CatalogProvider>): MediaCatalogProvider[] {
  const seen = new Set<string>();
  return group.deployments.flatMap((route) => {
    const provider = route.providerId ? providers.get(route.providerId) : undefined;
    const entry: MediaCatalogProvider = {
      providerId: provider?.id ?? "",
      name: provider?.name || kindName(route.kind),
      kind: provider?.kind ?? route.kind,
      model: route.model,
    };
    const key = `${entry.providerId}|${entry.kind}|${entry.model}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [entry];
  });
}

function vendorOf(group: CatalogGroup, spec: MediaModelSpec | null): string {
  if (group.vendor) return group.vendor;
  return spec ? spec.id.slice(0, spec.id.indexOf("/")) : "";
}

function catalogModel(
  group: CatalogGroup,
  classified: Classified,
  operator: MediaRate[] | null,
  providers: ReadonlyMap<string, CatalogProvider>,
): MediaCatalogModel {
  const reference = classified.spec?.rates ?? [];
  const source = operator ? "operator" : reference.length ? "reference" : "none";
  return {
    alias: group.alias,
    displayName: group.displayName || group.alias,
    vendor: vendorOf(group, classified.spec),
    enabled: group.enabled,
    modality: classified.modality,
    operations: classified.operations,
    indexedBy: classified.indexedBy,
    capabilities: classified.capabilities,
    pricing: {
      source,
      asOf: reference.length ? (classified.spec?.asOf ?? "") : "",
      estimated: source === "reference" ? Boolean(classified.spec?.estimated) : false,
      rates: operator ?? reference,
      referenceRates: reference,
    },
    providers: providersOf(group, providers),
  };
}

function catalogRoutes(models: readonly MediaCatalogModel[]): MediaCatalogRoute[] {
  return MEDIA_ROUTES.map((route) => ({
    ...route,
    path: `${API_PREFIX}${route.path}`,
    models: models
      .filter((model) => model.enabled && model.operations.includes(route.operation))
      .map((model) => model.alias)
      .sort(),
  }));
}

function revisionOf(routes: MediaCatalogRoute[], models: MediaCatalogModel[]): string {
  return createHash("sha256").update(JSON.stringify({ routes, models })).digest("hex").slice(0, REVISION_LENGTH);
}

async function loadGroups(): Promise<CatalogGroup[]> {
  const rows = await db.orm.public.ModelGroup.select("alias", "vendor", "displayName", "enabled")
    .include("deployments", (deployments) => deployments.select("kind", "model", "providerId"))
    .orderBy((group) => group.alias.asc())
    .all();
  return rows.map((row) => ({ ...row, deployments: row.deployments.map((route) => ({ ...route, providerId: route.providerId ?? null })) }));
}

async function loadDiscovered(ids: string[]): Promise<Map<string, DiscoveredModel[]>> {
  if (!ids.length) return new Map();
  const rows = await db.orm.public.ProviderConnection.select("id", "discovered")
    .where((provider) => provider.id.in(ids))
    .all();
  return new Map(rows.map((row) => [row.id, discoveredOf(row.discovered)]));
}

async function loadProviders(ids: string[]): Promise<Map<string, CatalogProvider>> {
  if (!ids.length) return new Map();
  const rows = await db.orm.public.ProviderConnection.select("id", "name", "kind")
    .where((provider) => provider.id.in(ids))
    .all();
  return new Map(rows.map((row) => [row.id, row]));
}

function providerIds(groups: readonly CatalogGroup[]): string[] {
  return [...new Set(groups.flatMap((group) => group.deployments.flatMap((route) => (route.providerId ? [route.providerId] : []))))];
}

export async function loadMediaCatalog(): Promise<MediaCatalog> {
  const [groups, prices] = await Promise.all([loadGroups(), operatorPriceMap()]);
  const unmatched = groups.filter((group) => !mediaSpecFor([...group.deployments.map((route) => route.model), group.alias].filter(Boolean)));
  const discovered = await loadDiscovered(providerIds(unmatched));
  const classified = groups.flatMap((group) => {
    const found = classify(group, discovered);
    return found ? [{ group, found }] : [];
  });
  const providers = await loadProviders(providerIds(classified.map((item) => item.group)));
  const models = classified.map(({ group, found }) => catalogModel(group, found, prices.get(group.alias) ?? null, providers));
  const routes = catalogRoutes(models);
  const catalog: MediaCatalog = {
    revision: revisionOf(routes, models),
    generatedAt: new Date().toISOString(),
    currency: "USD",
    routes,
    models,
  };
  cached = { catalog, loadedAt: Date.now() };
  return catalog;
}

export function mediaOnlyAliases(models: readonly MediaCatalogModel[]): Set<string> {
  const only = models.filter((model) => model.modality === "audio" || !model.capabilities.outputs.includes("text"));
  return new Set(only.map((model) => model.alias));
}

export async function cachedMediaCatalog(): Promise<MediaCatalog> {
  if (cached && Date.now() - cached.loadedAt < MEDIA_CATALOG_TTL_MS) return cached.catalog;
  return loadMediaCatalog();
}

export function forgetMediaCatalog(): void {
  cached = null;
}

export async function mediaModelFor(alias: string): Promise<MediaCatalogModel | null> {
  const wanted = modelAlias(alias);
  if (!wanted) return null;
  const catalog = await loadMediaCatalog();
  return catalog.models.find((model) => model.alias === wanted) ?? null;
}
