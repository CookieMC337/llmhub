import "server-only";
import db from "@/lib/db/prisma";
import { isUniqueViolation } from "@/lib/db/errors";
import { writeAudit } from "@/lib/audit";
import { reconcile, STORED_FIELDS, type StoredRow } from "@/lib/gateway/catalog/catalog-entries";
import { activationEntries, trustedKind } from "@/lib/gateway/catalog/model-catalog";
import { isReservedAlias } from "@/lib/gateway/catalog/model-alias";
import { forgetModelNames } from "@/lib/gateway/routing/name-route";
import { discoveredOf } from "@/lib/gateway/upstreams/provider-prices";
import { catalogRouting, getEnterprise } from "@/lib/settings/enterprise";
import type { DiscoveredModel } from "@/types/providers";
import type { CatalogSource } from "@/types/model-catalog";

const IMPORT_STRATEGY = "cost_lowest";
const IMPORT_RETRIES = 2;

type RouteTarget = {
  provider: { id: string; kind: string };
  model: DiscoveredModel;
  alias: string;
  vendor: string;
  displayName: string;
  strategy?: string;
};

type EntryRef = { providerId: string; upstreamId: string };

export async function addRoute(target: RouteTarget): Promise<"created" | "added" | "updated"> {
  const deployment = {
    kind: target.provider.kind,
    model: target.model.id,
    providerId: target.provider.id,
    weight: 1,
    costInput: String(target.model.costInputPer1k),
    costOutput: String(target.model.costOutputPer1k),
  };
  const existing = await db.orm.public.ModelGroup.select("vendor", "displayName")
    .include("deployments", (deployments) => deployments.select("id", "providerId", "model"))
    .where({ alias: target.alias })
    .first();
  if (!existing) {
    try {
      await db.orm.public.ModelGroup.create({
        alias: target.alias,
        strategy: target.strategy ?? IMPORT_STRATEGY,
        numRetries: IMPORT_RETRIES,
        vendor: target.vendor,
        displayName: target.displayName,
        deployments: (deployments) => deployments.create([deployment]),
      });
      forgetModelNames();
      return "created";
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      await db.orm.public.Deployment.create({ groupAlias: target.alias, ...deployment });
      return "added";
    }
  }
  if (!existing.vendor || !existing.displayName) {
    await db.orm.public.ModelGroup.where({ alias: target.alias }).updateAndCount({
      vendor: existing.vendor || target.vendor,
      displayName: existing.displayName || target.displayName,
    });
  }
  const duplicate = existing.deployments.find((dep) => dep.providerId === target.provider.id && dep.model === target.model.id);
  if (duplicate) {
    await db.orm.public.Deployment.where({ id: duplicate.id }).updateAndCount({
      costInput: deployment.costInput,
      costOutput: deployment.costOutput,
    });
    return "updated";
  }
  await db.orm.public.Deployment.create({ groupAlias: target.alias, ...deployment });
  return "added";
}

export async function markRouted(entry: { providerId: string; upstreamId: string; alias: string; name: string; vendor: string }): Promise<void> {
  const data = { alias: entry.alias, source: "route", confidence: 1, disabled: false };
  await db.orm.public.CatalogEntry.upsert({
    create: { providerId: entry.providerId, upstreamId: entry.upstreamId, name: entry.name, vendor: entry.vendor, ...data },
    update: data,
    conflictOn: { providerId: entry.providerId, upstreamId: entry.upstreamId },
  });
}

async function updateEntry(ref: EntryRef, data: { alias?: string; disabled: boolean; source: string; confidence: number }): Promise<void> {
  const updated = await db.orm.public.CatalogEntry.where({ providerId: ref.providerId, upstreamId: ref.upstreamId }).update(data);
  if (!updated) throw new Error("NOT_FOUND");
}

async function routeTarget(ref: EntryRef) {
  const [entry, provider] = await Promise.all([
    db.orm.public.CatalogEntry.select(...STORED_FIELDS)
      .where({ providerId: ref.providerId, upstreamId: ref.upstreamId })
      .first(),
    db.orm.public.ProviderConnection.select("id", "kind", "discovered").where({ id: ref.providerId }).first(),
  ]);
  if (!entry || !provider) throw new Error("NOT_FOUND");
  if (!entry.alias) throw new Error("CATALOG_TARGET_REQUIRED");
  const model =
    discoveredOf(provider.discovered).find((item) => item.id === entry.upstreamId) ??
    ({
      id: entry.upstreamId,
      name: entry.name || entry.upstreamId,
      ownedBy: "",
      contextLength: 0,
      costInputPer1k: 0,
      costOutputPer1k: 0,
      priceSource: "none",
    } satisfies DiscoveredModel);
  return { entry, provider, model };
}

async function unroute(entry: StoredRow): Promise<number> {
  return db.orm.public.Deployment.where({
    groupAlias: entry.alias,
    providerId: entry.providerId,
    model: entry.upstreamId,
  }).deleteAndCount();
}

export async function setEntryActive(actor: string, ref: EntryRef, active: boolean): Promise<void> {
  const { entry, provider, model } = await routeTarget(ref);
  if (active) {
    const outcome = await addRoute({
      provider,
      model,
      alias: entry.alias,
      vendor: entry.vendor,
      displayName: entry.name,
    });
    await markRouted(entry);
    await writeAudit({
      actor,
      action: "catalog.route_enable",
      objectType: "model",
      objectId: entry.alias,
      after: { provider: entry.providerId, model: entry.upstreamId, outcome },
    });
  } else {
    const removed = await unroute(entry);
    await updateEntry(ref, { disabled: true, source: "manual", confidence: 1 });
    await writeAudit({
      actor,
      action: "catalog.route_disable",
      objectType: "model",
      objectId: entry.alias,
      after: { provider: entry.providerId, model: entry.upstreamId, removed },
    });
  }
  await reconcile();
}

export async function assignEntry(actor: string, ref: EntryRef, alias: string): Promise<void> {
  const { entry, provider, model } = await routeTarget(ref);
  if (!alias) throw new Error("ALIAS_REQUIRED");
  if (isReservedAlias(alias)) throw new Error("ALIAS_RESERVED");
  if (alias === entry.alias) return;
  const wasRouted = entry.source === "route" && (await unroute(entry)) > 0;
  await updateEntry(ref, { alias, source: "manual", confidence: 1, disabled: false });
  if (wasRouted) {
    await addRoute({ provider, model, alias, vendor: entry.vendor, displayName: entry.name });
    await markRouted({ ...entry, alias });
  }
  await writeAudit({
    actor,
    action: "catalog.assign",
    objectType: "model",
    objectId: alias,
    before: { alias: entry.alias },
    after: { provider: entry.providerId, model: entry.upstreamId, alias, routed: wasRouted },
  });
  await reconcile();
}

export async function setGroupActive(actor: string, alias: string, active: boolean): Promise<void> {
  const group = await db.orm.public.ModelGroup.select("enabled").where({ alias }).first();
  if (group) {
    if (group.enabled === active) return;
    if (!(await db.orm.public.ModelGroup.where({ alias }).update({ enabled: active }))) throw new Error("NOT_FOUND");
    forgetModelNames();
    await writeAudit({
      actor,
      action: active ? "model.enable" : "model.disable",
      objectType: "model",
      objectId: alias,
      before: { enabled: group.enabled },
      after: { enabled: active },
    });
    return;
  }
  if (!active) return;
  await activateAlias(actor, alias);
  await reconcile();
}

export async function activateAlias(actor: string, alias: string): Promise<void> {
  const rows = await db.orm.public.CatalogEntry.select(...STORED_FIELDS)
    .where({ alias })
    .all();
  const routing = catalogRouting(await getEnterprise());
  const providerIds = [...new Set(rows.map((row) => row.providerId))];
  const providers = providerIds.length
    ? await db.orm.public.ProviderConnection.select("id", "kind", "discovered")
        .where((provider) => provider.id.in(providerIds))
        .all()
    : [];
  const byId = new Map(providers.map((provider) => [provider.id, provider]));
  const due = activationEntries(
    rows.flatMap((row) => {
      const provider = byId.get(row.providerId);
      return provider ? [{ ...row, source: row.source as CatalogSource, trusted: trustedKind(provider.kind), provider }] : [];
    }),
    routing.minConfidence,
  );
  if (!due.length) throw new Error("CATALOG_NOTHING_TO_ACTIVATE");
  for (const row of due) {
    const model = discoveredOf(row.provider.discovered).find((item) => item.id === row.upstreamId);
    if (!model) continue;
    await addRoute({
      provider: row.provider,
      model,
      alias,
      vendor: row.vendor,
      displayName: row.name,
    });
    await markRouted(row);
  }
  await writeAudit({
    actor,
    action: "catalog.activate",
    objectType: "model",
    objectId: alias,
    after: { routes: due.map((row) => ({ provider: row.providerId, model: row.upstreamId })) },
  });
}

export async function setGroupAutoRoutes(actor: string, alias: string, autoRoutes: boolean | null): Promise<void> {
  const group = await db.orm.public.ModelGroup.select("autoRoutes").where({ alias }).first();
  if (!group) throw new Error("NOT_FOUND");
  if (group.autoRoutes === autoRoutes) return;
  if (!(await db.orm.public.ModelGroup.where({ alias }).update({ autoRoutes }))) throw new Error("NOT_FOUND");
  await writeAudit({
    actor,
    action: "model.auto_routes",
    objectType: "model",
    objectId: alias,
    before: { autoRoutes: group.autoRoutes },
    after: { autoRoutes },
  });
}
