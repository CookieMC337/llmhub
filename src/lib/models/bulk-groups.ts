import "server-only";

import type { ZodType } from "zod";
import db from "@/lib/db/prisma";
import { writeAudits } from "@/lib/audit";
import { requirePlatformPermission } from "@/lib/auth/guards";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { forgetMediaCatalog } from "@/lib/gateway/media/media-catalog";
import { forgetModelNames } from "@/lib/gateway/routing/name-route";
import { groupReferences } from "@/lib/models/group-references";
import { forgetRemovedGroups, removeModelGroups } from "@/lib/models/groups";
import { bulkModelsEnabledSchema, bulkModelsSchema } from "@/schemas/models";
import type { BulkResult } from "@/types/models";

export function parseBulk<T>(schema: ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new Error("VALIDATION");
  return parsed.data;
}

function resultOf(aliases: string[], done: Iterable<string>): BulkResult {
  const finished = new Set(done);
  return {
    done: aliases.filter((alias) => finished.has(alias)),
    failed: aliases.filter((alias) => !finished.has(alias)).map((alias) => ({ alias, code: "NOT_FOUND" })),
  };
}

export async function switchModelGroups(actor: string, aliases: string[], enabled: boolean): Promise<BulkResult> {
  const known = await db.transaction(async (tx) => {
    const changed = await tx.orm.public.ModelGroup.where((group, { fns }) => fns.and(group.alias.in(aliases), group.enabled.eq(!enabled)))
      .select("alias")
      .updateAll({ enabled });
    await writeAudits(
      changed.map((group) => ({
        actor,
        action: enabled ? "model.enable" : "model.disable",
        objectType: "model",
        objectId: group.alias,
        before: { enabled: !enabled },
        after: { enabled },
      })),
      tx,
    );
    return tx.orm.public.ModelGroup.where((group) => group.alias.in(aliases))
      .select("alias")
      .all();
  });
  forgetModelNames();
  forgetMediaCatalog();
  return resultOf(
    aliases,
    known.map((group) => group.alias),
  );
}

export async function setModelGroupsEnabled(raw: unknown): Promise<BulkResult> {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const { aliases, enabled } = parseBulk(bulkModelsEnabledSchema, raw);
  return switchModelGroups(session.user.id, aliases, enabled);
}

export async function deleteModelGroups(raw: unknown): Promise<BulkResult> {
  const session = await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const { aliases } = parseBulk(bulkModelsSchema, raw);
  const removed = await db.transaction((tx) => removeModelGroups(tx, session.user.id, aliases));
  forgetRemovedGroups();
  return resultOf(aliases, removed);
}

export async function loadModelReferences(raw: unknown) {
  await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  return groupReferences(parseBulk(bulkModelsSchema, raw).aliases);
}
