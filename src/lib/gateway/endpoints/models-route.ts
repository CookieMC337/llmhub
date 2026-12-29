import "server-only";
import { NextResponse } from "next/server";
import { gateRequest, gateResponse, modelPermitted } from "@/lib/gateway/access/gate";
import { GateError } from "@/lib/gateway/errors";
import { apiKeyRequest } from "@/lib/gateway/protocols/messages";
import { AUTO_MODEL, modelEntry } from "@/lib/gateway/core";
import { anthropicPublicIds } from "@/lib/gateway/catalog/anthropic-native";
import { ANTHROPIC_ROUTE_PREFIX, API_ROUTE_PREFIX, modelAlias } from "@/lib/gateway/catalog/model-alias";
import { hiddenExtraNamesOf, nameIndex } from "@/lib/gateway/catalog/model-names";
import { splitVariant, VARIANT_LABELS, variantAlias } from "@/lib/gateway/catalog/model-variants";
import { CODEX_VERSION_PARAM, codexCatalog } from "@/lib/gateway/catalog/codex-catalog";
import { catalogFacts } from "@/lib/gateway/catalog/model-context";
import { pricedModels } from "@/lib/gateway/catalog/model-pricing";
import { canonicalModel, modelResolver } from "@/lib/gateway/routing/name-route";
import { listedIn, routeOf, subscriptionDirectModel } from "@/lib/gateway/routing/route-pool";
import { outputModality, plainOutputs } from "@/lib/models/capabilities";
import { modelRole } from "@/lib/models/model-role";
import { cachedMediaCatalog, mediaOnlyAliases } from "@/lib/gateway/media/media-catalog";
import { MEDIA_ROUTES } from "@/lib/gateway/media/media-routes";
import { errorFields } from "@/lib/logging/format";
import { logger } from "@/lib/logging/logger";
import type { JsonMap } from "@/types/gateway";
import type { PublicModel } from "@/types/models";
import type { PublicPool } from "@/types/routing";
import type { MediaCatalogModel, MediaOperation } from "@/types/media";
import type { PublicCapabilities } from "@/types/model-capabilities";

const GATEWAY_DISCOVERY_LIMIT = "1000";

const CLAUDE_SHAPED = /claude|anthropic/i;

function routedId(id: string, pool: PublicPool, surface: PublicPool): string {
  return pool === surface ? id : `${API_ROUTE_PREFIX}${id}`;
}

function labelled(model: PublicModel, id: string, notes: string[]): PublicModel {
  if (!notes.length) return model;
  return { ...model, displayName: `${model.displayName || id} (${notes.join(", ")})` };
}

function listedOnPool(model: PublicModel, pool: PublicPool, surface: PublicPool): boolean {
  if (surface === "subscription" && pool === "api" && subscriptionDirectModel(model)) return false;
  return listedIn(model, pool);
}

export function capabilityFields(capabilities: PublicCapabilities | undefined): JsonMap {
  if (!capabilities) return {};
  const { inputs, parameters, voices } = capabilities;
  const outputs = plainOutputs(capabilities.outputs);
  const modality = outputModality(capabilities.outputs) ?? `${inputs.join("+")}->${outputs.join("+")}`;
  return {
    ...(inputs.length && outputs.length ? { architecture: { modality, input_modalities: inputs, output_modalities: outputs } } : {}),
    ...(parameters ? { supported_parameters: parameters } : {}),
    ...(voices.length ? { supported_voices: voices } : {}),
  };
}

function servingPool(model: PublicModel, pool: PublicPool): PublicPool {
  return pool === "subscription" && subscriptionDirectModel(model) ? "api" : pool;
}

function routedEntry(model: PublicModel, id: string, pool: PublicPool, surface: PublicPool, created: Date, notes: string[] = []): JsonMap {
  return { ...pricedEntry(model, id, pool, surface, created, notes), ...capabilityFields(model.capabilities?.[servingPool(model, pool)]) };
}

function pricedEntry(model: PublicModel, id: string, pool: PublicPool, surface: PublicPool, created: Date, notes: string[]): JsonMap {
  if (pool !== surface) {
    return modelEntry(routedId(id, pool, surface), created, model.pricing, labelled(model, id, ["API", ...notes]), "api");
  }
  const origin = labelled(model, id, notes);
  if (surface === "subscription" && subscriptionDirectModel(model)) {
    return modelEntry(id, created, model.pricing, origin, "api");
  }
  return surface === "subscription"
    ? modelEntry(id, created, model.subscriptionPricing, origin, "subscription")
    : modelEntry(id, created, model.pricing, origin);
}

function ownedNames(model: PublicModel, owners: ReadonlyMap<string, string>, includeHidden: boolean): string[] {
  const hidden = includeHidden ? null : new Set(hiddenExtraNamesOf(model.hiddenExtraNames, model.extraNames));
  return model.extraNames.filter((name) => owners.get(name) === model.alias && (!hidden || !hidden.has(name)));
}

function nameEntries(
  model: PublicModel,
  owners: ReadonlyMap<string, string>,
  pool: PublicPool,
  surface: PublicPool,
  created: Date,
  includeHidden: boolean,
): JsonMap[] {
  const notes = (name: string) => (model.displayName ? [name] : []);
  return ownedNames(model, owners, includeHidden).map((name) => routedEntry(model, name, pool, surface, created, notes(name)));
}

function variantEntries(model: PublicModel, pool: PublicPool, surface: PublicPool, created: Date, taken: ReadonlySet<string>) {
  const viaApi = pool !== surface;
  const directApi = !viaApi && surface === "subscription" && subscriptionDirectModel(model);
  const variantPool: PublicPool = directApi ? "api" : pool;
  const name = model.displayName || model.alias;
  return model.variants
    .filter((route) => route.pools.includes(variantPool) && !taken.has(variantAlias(model.alias, route.variant)))
    .map(({ variant }) => {
      const label = viaApi ? `${name} (API, ${VARIANT_LABELS[variant]})` : `${name} (${VARIANT_LABELS[variant]})`;
      const id = routedId(variantAlias(model.alias, variant), pool, surface);
      const route = viaApi || directApi ? "api" : surface === "subscription" ? "subscription" : undefined;
      return {
        ...modelEntry(id, created, null, { ...model, displayName: label }, route),
        ...capabilityFields(model.capabilities?.[variantPool]),
        variant,
      };
    });
}

function routePools(surface: PublicPool): PublicPool[] {
  return surface === "subscription" ? ["subscription", "api"] : ["api"];
}

export function modelEntries(
  models: PublicModel[],
  surface: PublicPool,
  allowed: (alias: string) => boolean,
  created: Date,
  { extraNames = true }: { extraNames?: boolean } = {},
): JsonMap[] {
  const taken = new Set(models.map((model) => model.alias));
  const owners = extraNames ? nameIndex(models, taken) : new Map<string, string>();
  const permitted = models.filter((model) => allowed(model.alias));
  return routePools(surface).flatMap((pool) =>
    permitted
      .filter((model) => listedOnPool(model, pool, surface))
      .flatMap((model) => [
        routedEntry(model, model.alias, pool, surface, created),
        ...variantEntries(model, pool, surface, created, taken),
        ...nameEntries(model, owners, pool, surface, created, false),
      ]),
  );
}

export function extraNameEntries(models: PublicModel[], surface: PublicPool, allowed: (alias: string) => boolean, created: Date): JsonMap[] {
  const owners = nameIndex(models, new Set(models.map((model) => model.alias)));
  const permitted = models.filter((model) => allowed(model.alias));
  return routePools(surface).flatMap((pool) =>
    permitted.filter((model) => listedOnPool(model, pool, surface)).flatMap((model) => nameEntries(model, owners, pool, surface, created, true)),
  );
}

function nativeAliasEntries(
  models: PublicModel[],
  surface: PublicPool,
  allowed: (alias: string) => boolean,
  created: Date,
  resolve: (model: string) => string,
): JsonMap[] {
  return models
    .filter((model) => allowed(model.alias) && listedIn(model, surface))
    .flatMap((model) =>
      anthropicPublicIds(model.alias)
        .filter((id) => resolve(id) === model.alias)
        .map((id) => routedEntry(model, id, surface, surface, created)),
    );
}

export function gatewayDiscoveryEntries(entries: JsonMap[]): JsonMap[] {
  return entries
    .filter((entry) => modelRole([String(entry.id), String(entry.display_name ?? "")]) === "chat")
    .filter((entry) => !(entry.variant === "fast" || entry.variant === "ultrafast") || !CLAUDE_SHAPED.test(String(entry.id)))
    .map((entry) => {
      const id = String(entry.id);
      return CLAUDE_SHAPED.test(id) ? entry : { ...entry, id: `${ANTHROPIC_ROUTE_PREFIX}${id}` };
    });
}

const MEDIA_FILTERS: ReadonlySet<string> = new Set(["image", "audio", "video", "speech", "transcription"]);
const FILTER_OPERATIONS: Readonly<Record<string, readonly MediaOperation[]>> = {
  speech: ["audio.speech"],
  transcription: ["audio.transcription", "audio.translation"],
};

export function mediaModalityFilter(value: string | null): ReadonlySet<string> | null {
  if (!value) return null;
  const wanted = value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return wanted.length && wanted.every((item) => MEDIA_FILTERS.has(item)) ? new Set(wanted) : null;
}

function matchesFilter(model: MediaCatalogModel, filter: ReadonlySet<string>): boolean {
  if (filter.has(model.modality)) return true;
  return [...filter].some((item) => FILTER_OPERATIONS[item]?.some((operation) => model.operations.includes(operation)));
}

export function mediaModelFields(model: MediaCatalogModel): JsonMap {
  const { capabilities, pricing } = model;
  return {
    architecture: { modality: model.modality, input_modalities: capabilities.inputs, output_modalities: capabilities.outputs },
    media: {
      operations: model.operations,
      endpoints: MEDIA_ROUTES.filter((route) => model.operations.includes(route.operation)).map((route) => ({
        operation: route.operation,
        method: route.method,
        path: route.path,
      })),
      capabilities: {
        sizes: capabilities.sizes,
        qualities: capabilities.qualities,
        formats: capabilities.formats,
        voices: capabilities.voices,
        durations: capabilities.durations,
        resolutions: capabilities.resolutions,
        max_images: capabilities.maxImages,
        max_input_characters: capabilities.maxInputCharacters,
        streaming: capabilities.streaming,
        ...(capabilities.aspectRatios?.length ? { aspect_ratios: capabilities.aspectRatios } : {}),
        ...(capabilities.frames?.length ? { frame_images: capabilities.frames } : {}),
        ...(capabilities.sound === undefined ? {} : { generate_audio: capabilities.sound }),
      },
      pricing: {
        currency: "USD",
        source: pricing.source,
        as_of: pricing.asOf,
        estimated: pricing.estimated,
        rates: pricing.rates,
      },
    },
  };
}

export function mediaNames(models: readonly PublicModel[], media: readonly MediaCatalogModel[]): Map<string, MediaCatalogModel> {
  const byAlias = new Map(media.map((model) => [model.alias, model]));
  const names = new Map<string, MediaCatalogModel>();
  for (const model of models) {
    const found = byAlias.get(model.alias);
    if (!found) continue;
    for (const name of [model.alias, ...model.extraNames, ...model.variants.map((route) => variantAlias(model.alias, route.variant))]) {
      if (!names.has(name)) names.set(name, found);
    }
  }
  return names;
}

export function withMediaFields(
  entries: JsonMap[],
  names: ReadonlyMap<string, MediaCatalogModel>,
  filter: ReadonlySet<string> | null,
): JsonMap[] {
  return entries.flatMap((entry) => {
    const media = names.get(String(entry.id));
    if (filter && (!media || !matchesFilter(media, filter))) return [];
    return [media ? { ...entry, ...mediaModelFields(media) } : entry];
  });
}

async function publicMediaModels(required: boolean): Promise<MediaCatalogModel[]> {
  try {
    return (await cachedMediaCatalog()).models;
  } catch (err) {
    if (required) throw err;
    logger.warn("models.media_catalog_failed", errorFields(err));
    return [];
  }
}

async function conversational(models: PublicModel[]): Promise<PublicModel[]> {
  const media = mediaOnlyAliases(await publicMediaModels(false));
  return models.filter((model) => !media.has(model.alias));
}

function listResponse(data: JsonMap[]): Response {
  return NextResponse.json({
    object: "list",
    data,
    has_more: false,
    first_id: data[0]?.id ?? null,
    last_id: data.at(-1)?.id ?? null,
  });
}

function systemOneList(models: PublicModel[], allowed: (alias: string) => boolean, created: Date, sdk: boolean): Response {
  const owners = nameIndex(models, new Set(models.map((model) => model.alias)));
  const available = models.filter((model) => model.systemOne && listedIn(model, "api") && allowed(model.alias));
  if (!sdk) {
    return listResponse(
      available.flatMap((model) => [
        routedEntry(model, model.alias, "api", "api", created),
        ...nameEntries(model, owners, "api", "api", created, false),
      ]),
    );
  }
  return NextResponse.json({
    models: available.flatMap((model) =>
      [model.alias, ...ownedNames(model, owners, false)].map((name) => ({
        name,
        description: model.displayName || model.alias,
        release_date: model.systemOne?.releaseDate ?? "",
      })),
    ),
  });
}

export function listModelsRoute(pool: PublicPool) {
  return async (req: Request): Promise<Response> => {
    try {
      const principal = await gateRequest(apiKeyRequest(req), pool);
      const created = new Date();
      const models = [...(await pricedModels(created)), AUTO_MODEL];
      const allowed = (alias: string) => modelPermitted(principal, alias);
      const query = new URL(req.url).searchParams;
      const typeSafe = req.headers.has("x-typesafe-sdk");
      if (pool === "api" && (typeSafe || query.get("output_modalities") === "decisions")) {
        return systemOneList(models, allowed, created, typeSafe);
      }
      if (query.has(CODEX_VERSION_PARAM)) {
        const chat = await conversational(models);
        const aliases = modelEntries(chat, pool, allowed, created, { extraNames: false });
        const named = extraNameEntries(chat, pool, allowed, created);
        return NextResponse.json(codexCatalog(aliases, pool, await catalogFacts(), named));
      }
      const listed = modelEntries(models, pool, allowed, created);
      if (pool === "api") {
        const filter = mediaModalityFilter(query.get("output_modalities"));
        return listResponse(withMediaFields(listed, mediaNames(models, await publicMediaModels(Boolean(filter))), filter));
      }
      const gatewayDiscovery = pool === "subscription" && query.get("limit") === GATEWAY_DISCOVERY_LIMIT;
      if (!gatewayDiscovery) return listResponse(listed);
      const chat = await conversational(models);
      const native = nativeAliasEntries(chat, pool, allowed, created, await modelResolver());
      return listResponse(gatewayDiscoveryEntries([...modelEntries(chat, pool, allowed, created), ...native]));
    } catch (err) {
      return gateResponse(err, req);
    }
  };
}

export function retrieveModelRoute(pool: PublicPool) {
  return async (req: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> => {
    try {
      const principal = await gateRequest(apiKeyRequest(req), pool);
      const requested = modelAlias((await ctx.params).id);
      const { alias } = routeOf(requested, pool);
      const listId = requested.toLowerCase().startsWith(ANTHROPIC_ROUTE_PREFIX) ? requested.slice(ANTHROPIC_ROUTE_PREFIX.length) : requested;
      const created = new Date();
      const base = splitVariant(alias)?.alias;
      const resolved = await canonicalModel(alias);
      const named = resolved === alias ? undefined : resolved;
      const lookup = [alias, base, named].filter((name): name is string => Boolean(name));
      const models = alias === AUTO_MODEL.alias ? [AUTO_MODEL] : await pricedModels(created, lookup);
      const allowed = (model: string) => modelPermitted(principal, model);
      const entries = [
        ...modelEntries(models, pool, allowed, created, { extraNames: false }),
        ...extraNameEntries(models, pool, allowed, created),
      ];
      const ownerId = named && listId.endsWith(alias) ? `${listId.slice(0, listId.length - alias.length)}${named}` : named;
      const directId =
        pool === "subscription" && listId.toLowerCase().startsWith(API_ROUTE_PREFIX) ? listId.slice(API_ROUTE_PREFIX.length) : undefined;
      const directOwnerId =
        directId && named && directId.endsWith(alias) ? `${directId.slice(0, directId.length - alias.length)}${named}` : undefined;
      const entry =
        entries.find((candidate) => candidate.id === listId) ??
        (ownerId ? entries.find((candidate) => candidate.id === ownerId) : undefined) ??
        (directId ? entries.find((candidate) => candidate.id === directId && candidate.route === "api") : undefined) ??
        (directOwnerId ? entries.find((candidate) => candidate.id === directOwnerId && candidate.route === "api") : undefined);
      if (!entry) throw new GateError(404, "model_not_found", "model not found", { param: "id" });
      if (pool !== "api") return NextResponse.json({ ...entry, id: requested });
      const media = mediaNames(models, await publicMediaModels(false)).get(String(entry.id));
      return NextResponse.json({ ...entry, ...(media ? mediaModelFields(media) : {}), id: requested });
    } catch (err) {
      return gateResponse(err, req);
    }
  };
}
