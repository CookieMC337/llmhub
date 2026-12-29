import "server-only";

import { requirePlatformPermission } from "@/lib/auth/guards";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { reconcile } from "@/lib/gateway/catalog/catalog-entries";
import { activateAlias } from "@/lib/gateway/catalog/catalog-routes";
import { runAction, isActionFail } from "@/lib/http/action-result";
import { deleteModelGroups, parseBulk, switchModelGroups } from "@/lib/models/bulk-groups";
import { loadCatalog } from "@/lib/models/catalog";
import { bulkModelsEnabledSchema } from "@/schemas/models";
import type { BulkFailure, BulkResult } from "@/types/models";
import type { CatalogView } from "@/types/model-catalog";

export type BulkCatalogResult = BulkResult & { view: CatalogView };

async function activateMissing(actor: string, aliases: string[]): Promise<BulkResult> {
  const done: string[] = [];
  const failed: BulkFailure[] = [];
  for (const alias of aliases) {
    const result = await runAction(() => activateAlias(actor, alias));
    if (isActionFail(result, { notify: false })) failed.push({ alias, code: result.error });
    else done.push(alias);
  }
  return { done, failed };
}

export async function setCatalogGroupsActive(raw: unknown): Promise<BulkCatalogResult> {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const { aliases, enabled } = parseBulk(bulkModelsEnabledSchema, raw);
  const switched = await switchModelGroups(session.user.id, aliases, enabled);
  if (!enabled || !switched.failed.length) return { ...switched, view: await loadCatalog() };
  const created = await activateMissing(
    session.user.id,
    switched.failed.map((failure) => failure.alias),
  );
  if (created.done.length) await reconcile();
  return { done: [...switched.done, ...created.done], failed: created.failed, view: await loadCatalog() };
}

export async function deleteCatalogGroups(raw: unknown): Promise<BulkCatalogResult> {
  const result = await deleteModelGroups(raw);
  if (result.done.length) await reconcile();
  return { ...result, view: await loadCatalog() };
}
