import "server-only";

import db from "@/lib/db/prisma";
import { requirePermission } from "@/lib/auth/guards";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { setupLinks } from "@/lib/auth/scope";
import { cachedMediaCatalog, mediaOnlyAliases } from "@/lib/gateway/media/media-catalog";
import { effectivePool, listedIn, routable, routePool } from "@/lib/gateway/routing/route-pool";
import { errorFields } from "@/lib/logging/format";
import { logger } from "@/lib/logging/logger";
import { chatChoices, modelRole, type ModelRole } from "@/lib/models/model-role";
import type { FeatureModelChoice, PooledModelChoice } from "@/types/models";
import type { RoutePool } from "@/types/routing";

function routedGroups() {
  return db.orm.public.ModelGroup.select("alias", "enabled", "displayName", "subscriptionDirect").include("deployments", (deployments) =>
    deployments.select("kind", "model").include("provider", (provider) => provider.select("name", "kind", "internal")),
  );
}

type RoleSource = { alias: string; displayName: string; deployments: { model: string }[] };

async function mediaOnly(): Promise<ReadonlySet<string>> {
  try {
    return mediaOnlyAliases((await cachedMediaCatalog()).models);
  } catch (err) {
    logger.warn("models.media_catalog_failed", errorFields(err));
    return new Set();
  }
}

function groupRole(group: RoleSource, media: ReadonlySet<string>): ModelRole {
  const role = modelRole([...group.deployments.map((deployment) => deployment.model), group.alias, group.displayName]);
  return role === "chat" && media.has(group.alias) ? "media" : role;
}

export async function enabledModelChoices(): Promise<PooledModelChoice[]> {
  const [groups, media] = await Promise.all([
    routedGroups()
      .where({ enabled: true })
      .orderBy((group) => group.alias.asc())
      .all(),
    mediaOnly(),
  ]);
  return groups.map((group) => ({
    alias: group.alias,
    label: group.displayName || group.alias,
    role: groupRole(group, media),
    pools: [...new Set(group.deployments.map(routePool))],
    subscriptionDirect: Boolean(group.subscriptionDirect),
  }));
}

export async function apiModelChoices(): Promise<PooledModelChoice[]> {
  return (await enabledModelChoices()).filter((choice) => listedIn(choice, "api"));
}

export function servesInternally(choice: Pick<PooledModelChoice, "pools">): boolean {
  return choice.pools.includes("internal") || choice.pools.includes("api");
}

export async function featureModelChoices(): Promise<FeatureModelChoice[]> {
  return (await enabledModelChoices()).filter(servesInternally).map(({ pools, ...choice }) => ({
    ...choice,
    internal: !pools.includes("api"),
  }));
}

export async function routableAliases(surface: RoutePool, aliases: readonly string[]): Promise<Set<string>> {
  const wanted = [...new Set(aliases.filter(Boolean))];
  if (!wanted.length) return new Set();
  const groups = await routedGroups()
    .where({ enabled: true })
    .where((group) => group.alias.in(wanted))
    .all();
  return new Set(
    groups
      .filter((group) => group.deployments.some(routable(effectivePool(surface, group.deployments, Boolean(group.subscriptionDirect)))))
      .map((group) => group.alias),
  );
}

export async function routedProviderNames(surface: RoutePool, aliases: readonly string[]): Promise<Record<string, string[]>> {
  const wanted = [...new Set(aliases.filter(Boolean))];
  if (!wanted.length) return {};
  const groups = await routedGroups()
    .where({ enabled: true })
    .where((group) => group.alias.in(wanted))
    .all();
  return Object.fromEntries(
    groups.map((group) => [
      group.alias,
      [
        ...new Set(
          group.deployments
            .filter(routable(effectivePool(surface, group.deployments, Boolean(group.subscriptionDirect))))
            .map((deployment) => deployment.provider?.name || deployment.kind),
        ),
      ].sort((a, b) => a.localeCompare(b)),
    ]),
  );
}

export async function assertModelRoles(checks: { alias: string; role: ModelRole }[]): Promise<void> {
  const wanted = checks.filter((check) => check.alias);
  if (!wanted.length) return;
  const groups = await routedGroups()
    .where((group) => group.alias.in([...new Set(wanted.map((check) => check.alias))]))
    .all();
  const media = await mediaOnly();
  const byAlias = new Map(groups.map((group) => [group.alias, group]));
  for (const check of wanted) {
    const group = byAlias.get(check.alias);
    if (!group) throw new Error("UNKNOWN_MODEL");
    if (!group.enabled || !group.deployments.some(routable("internal"))) throw new Error("MODEL_NOT_ROUTABLE");
    if (groupRole(group, media) !== check.role) throw new Error("MODEL_ROLE");
  }
}

export async function loadAliases() {
  const session = await requirePermission(PERMISSIONS.PLAYGROUND_USE);
  const [choices, providers] = await Promise.all([
    apiModelChoices(),
    db.orm.public.ProviderConnection.aggregate((aggregate) => ({ total: aggregate.count() })).then((result) => result.total),
  ]);
  return { models: chatChoices(choices).map((choice) => choice.alias), providers, setupLinks: setupLinks(session) };
}
