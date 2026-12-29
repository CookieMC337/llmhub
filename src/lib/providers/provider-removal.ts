import "server-only";

import db, { type Queryable } from "@/lib/db/prisma";
import { atomic } from "@/lib/db/sql";
import { asStringArray } from "@/lib/gateway/core";
import { notifyLive } from "@/lib/updates/live-topics";
import { forgetJournalLogin } from "@/lib/gateway/upstreams/credentials";

type EmptiedGroup = {
  alias: string;
  enabled: boolean;
  billingMode: string;
  overflowGroup: string;
  fallbackGroups: unknown;
  autoRoutes: boolean | null;
  mergeSystemMessages: boolean;
  sessionAffinity: boolean;
  priceWindows: number;
  mediaPrice?: boolean;
};

export function catalogOwnedGroups(emptied: EmptiedGroup[], referenced: Set<string>): string[] {
  return emptied
    .filter(
      (group) =>
        group.enabled &&
        group.billingMode === "routed" &&
        group.autoRoutes === null &&
        !group.mergeSystemMessages &&
        !group.sessionAffinity &&
        !group.overflowGroup &&
        asStringArray(group.fallbackGroups).length === 0 &&
        group.priceWindows === 0 &&
        !group.mediaPrice &&
        !referenced.has(group.alias),
    )
    .map((group) => group.alias);
}

async function emptiedPlan(q: Queryable, id: string, touched: string[]) {
  if (!touched.length) return { removedGroups: [], emptyGroups: [] };
  const remaining = await q.orm.public.Deployment.where((route) => route.groupAlias.in(touched))
    .select("groupAlias", "providerId")
    .all();
  const served = new Set(remaining.filter((route) => route.providerId !== id).map((route) => route.groupAlias));
  const emptiedAliases = touched.filter((alias) => !served.has(alias));
  if (!emptiedAliases.length) return { removedGroups: [], emptyGroups: [] };
  const emptied = await q.orm.public.ModelGroup.where((group) => group.alias.in(emptiedAliases))
    .select("alias", "enabled", "billingMode", "overflowGroup", "fallbackGroups", "autoRoutes", "mergeSystemMessages", "sessionAffinity")
    .include("priceWindows", (windows) => windows.count())
    .all();
  const others = await q.orm.public.ModelGroup.where((group) => group.alias.notIn(touched))
    .select("overflowGroup", "fallbackGroups")
    .all();
  const referenced = new Set(others.flatMap((group) => [group.overflowGroup, ...asStringArray(group.fallbackGroups)]));
  const priced = await q.orm.public.MediaPrice.where((price) => price.alias.in(emptiedAliases))
    .select("alias")
    .all();
  const pricedAliases = new Set(priced.map((price) => price.alias));
  const removedGroups = catalogOwnedGroups(
    emptied.map((group) => ({ ...group, mediaPrice: pricedAliases.has(group.alias) })),
    referenced,
  );
  return { removedGroups, emptyGroups: emptied.map((group) => group.alias).filter((alias) => !removedGroups.includes(alias)) };
}

async function touchedGroups(q: Queryable, id: string): Promise<{ routes: number; touched: string[] }> {
  const routes = await q.orm.public.Deployment.where({ providerId: id }).select("groupAlias").all();
  return { routes: routes.length, touched: [...new Set(routes.map((route) => route.groupAlias))] };
}

export async function providerRemovalPlan(id: string) {
  const { touched } = await touchedGroups(db, id);
  return emptiedPlan(db, id, touched);
}

type EmptyGroupRemoval = (tx: Queryable, emptyGroups: string[]) => Promise<string[]>;

export async function removeProviderConnection(id: string, removeEmpty: EmptyGroupRemoval = async () => []) {
  const removed = await db.transaction(async (tx) => {
    const { routes, touched } = await touchedGroups(tx, id);
    const shared = await tx.orm.public.SubAddAccount.where({ providerId: id }).select("linkId").first();
    await tx.orm.public.Deployment.where({ providerId: id }).deleteAndCount();
    const row = await tx.orm.public.ProviderConnection.where({ id }).delete();
    if (!row) throw new Error("NOT_FOUND");
    if (shared?.linkId) {
      const link = await tx.orm.public.SubAddLink.where({ id: shared.linkId }).select("added").forUpdate().first();
      if (link && link.added > 0) {
        await atomic.increment(tx, "SubAddLink", { id: shared.linkId, added: link.added }, { added: -1 });
      }
    }
    const { removedGroups, emptyGroups } = await emptiedPlan(tx, id, touched);
    if (removedGroups.length) {
      await tx.orm.public.ModelGroup.where((group) => group.alias.in(removedGroups)).deleteAndCount();
    }
    const deletedGroups = await removeEmpty(tx, emptyGroups);
    return { row, routes, removedGroups, emptyGroups: emptyGroups.filter((alias) => !deletedGroups.includes(alias)), deletedGroups };
  });
  await forgetJournalLogin(id);
  notifyLive("limits");
  return removed;
}
