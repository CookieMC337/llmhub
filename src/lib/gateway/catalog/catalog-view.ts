import "server-only";
import db from "@/lib/db/prisma";
import { STORED_FIELDS, type StoredRow } from "@/lib/gateway/catalog/catalog-entries";
import { CATALOG_REFRESH_MS, getCatalogState, jevErrorOutdated } from "@/lib/gateway/catalog/catalog-state";
import { jevRoute } from "@/lib/gateway/catalog/jev";
import { catalogStatus, splitTag, trustedKind } from "@/lib/gateway/catalog/model-catalog";
import { discoveredOf } from "@/lib/gateway/upstreams/provider-prices";
import { modelCapabilities, modelDetails, reportedCapabilities } from "@/lib/models/capabilities";
import { modelRole } from "@/lib/models/model-role";
import { routeState } from "@/lib/models/route-state";
import { catalogRouting, getEnterprise } from "@/lib/settings/enterprise";
import type {
  CatalogEntryView,
  CatalogFamilyView,
  CatalogGroupView,
  CatalogSource,
  CatalogState,
  CatalogView,
  JevSettings,
} from "@/types/model-catalog";
import type { DiscoveredModel } from "@/types/providers";

const STATE_ORDER = { active: 0, disabled: 1, missing: 2 } as const;

function entryView(row: StoredRow, provider: { name: string; kind: string }): CatalogEntryView {
  const source = row.source as CatalogSource;
  return {
    providerId: row.providerId,
    providerName: provider.name,
    kind: provider.kind,
    upstreamId: row.upstreamId,
    name: row.name,
    source,
    confidence: row.confidence,
    status: catalogStatus({ source, disabled: row.disabled }),
    trusted: trustedKind(provider.kind),
  };
}

type GroupDraft = Omit<CatalogGroupView, "capabilities" | "details">;
type ModelLookup = (entry: CatalogEntryView) => DiscoveredModel | undefined;

function modelLookup(providers: { id: string; discovered: unknown }[]): ModelLookup {
  const byProvider = new Map(
    providers.map((provider) => [provider.id, new Map(discoveredOf(provider.discovered).map((model) => [model.id, model]))]),
  );
  return (entry) => byProvider.get(entry.providerId)?.get(entry.upstreamId);
}

function withCapabilities(group: GroupDraft, lookup: ModelLookup): CatalogGroupView {
  const active = group.entries.filter((entry) => entry.status === "active");
  const serving = active.length ? active : group.entries;
  const models = serving.flatMap((entry) => lookup(entry) ?? []);
  const names = [...serving.map((entry) => entry.upstreamId), group.alias, group.displayName];
  return {
    ...group,
    capabilities: modelCapabilities(models.map(reportedCapabilities), names),
    details: modelDetails(models, names),
  };
}

function familiesOf(groups: CatalogGroupView[], lookup: ModelLookup): CatalogFamilyView[] {
  const byFamily = new Map<string, CatalogGroupView[]>();
  for (const group of groups) {
    const family = splitTag(group.alias).base;
    byFamily.set(family, [...(byFamily.get(family) ?? []), group]);
  }
  const families = [...byFamily].map(([family, variants]) => {
    variants.sort((a, b) => Number(Boolean(a.tag)) - Number(Boolean(b.tag)) || a.tag.localeCompare(b.tag));
    const lead = variants[0]!;
    return {
      family,
      vendor: variants.find((variant) => variant.vendor)?.vendor ?? "",
      displayName: lead.tag ? "" : lead.displayName,
      role: modelRole(
        [
          ...variants.flatMap((variant) => variant.entries.map((entry) => entry.upstreamId)),
          family,
          ...variants.map((variant) => variant.displayName),
        ],
        variants.flatMap((variant) => variant.entries.flatMap((entry) => lookup(entry)?.outputModalities ?? [])),
      ),
      variants,
    };
  });
  const rank = (family: CatalogFamilyView) => Math.min(...family.variants.map((variant) => STATE_ORDER[variant.state]));
  return families.sort((a, b) => rank(a) - rank(b) || a.family.localeCompare(b.family));
}

async function withCurrentJev(state: CatalogState | null, settings: JevSettings | undefined) {
  if (!state || !jevErrorOutdated(state, settings)) return state;
  const { scheduleCatalogTask } = await import("@/lib/gateway/catalog/catalog-tasks");
  await scheduleCatalogTask({ task: "rebuild" });
  return { ...state, jev: { ...state.jev, error: "", configured: Boolean(await jevRoute(settings)) } };
}

export async function loadCatalogView(): Promise<Omit<CatalogView, "canManage" | "canConfigure">> {
  const [rows, providers, groups, state, enterprise] = await Promise.all([
    db.orm.public.CatalogEntry.select(...STORED_FIELDS).all(),
    db.orm.public.ProviderConnection.select("id", "name", "kind", "discovered").all(),
    db.orm.public.ModelGroup.select("alias", "enabled", "vendor", "displayName", "autoRoutes")
      .include("deployments", (deployments) => deployments.select("id").include("provider", (provider) => provider.select("enabled")))
      .orderBy((group) => group.alias.asc())
      .all(),
    getCatalogState(),
    getEnterprise(),
  ]);
  const byId = new Map(providers.map((provider) => [provider.id, provider]));
  const views = new Map<string, GroupDraft>();
  for (const group of groups) {
    views.set(group.alias, {
      alias: group.alias,
      tag: splitTag(group.alias).tag,
      vendor: group.vendor,
      displayName: group.displayName,
      state: group.enabled ? "active" : "disabled",
      routing: routeState(group.deployments.map((deployment) => deployment.provider?.enabled !== false)),
      autoRoutes: group.autoRoutes,
      entries: [],
    });
  }
  for (const row of rows) {
    const provider = byId.get(row.providerId);
    if (!provider || !row.alias) continue;
    const view = views.get(row.alias) ?? {
      alias: row.alias,
      tag: splitTag(row.alias).tag,
      vendor: "",
      displayName: "",
      state: "missing" as const,
      routing: "none" as const,
      autoRoutes: null,
      entries: [],
    };
    view.entries.push(entryView(row, provider));
    if (view.state === "missing") {
      view.vendor ||= row.vendor;
      view.displayName ||= row.name;
    }
    views.set(row.alias, view);
  }
  const list = [...views.values()];
  for (const view of list) {
    view.entries.sort(
      (a, b) =>
        Number(b.status === "active") - Number(a.status === "active") ||
        a.providerName.localeCompare(b.providerName) ||
        a.upstreamId.localeCompare(b.upstreamId),
    );
  }
  const lookup = modelLookup(providers);
  return {
    families: familiesOf(
      list.map((view) => withCapabilities(view, lookup)),
      lookup,
    ),
    tags: [...new Set(list.map((view) => view.tag).filter(Boolean))].sort(),
    state: await withCurrentJev(state, enterprise.catalog_jev),
    refreshMs: CATALOG_REFRESH_MS,
    jevReady: Boolean(await jevRoute(enterprise.catalog_jev)),
    autoRoutesDefault: catalogRouting(enterprise).autoRoutes,
  };
}
