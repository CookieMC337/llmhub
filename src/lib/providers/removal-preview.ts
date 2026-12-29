import "server-only";

import { requirePlatformPermission } from "@/lib/auth/guards";
import { hasPerm, PERMISSIONS } from "@/lib/auth/permissions";
import { groupReferences } from "@/lib/models/group-references";
import { providerRemovalPlan } from "@/lib/providers/provider-removal";
import { MAX_BULK_MODELS } from "@/schemas/models";
import type { ProviderRemovalPreview } from "@/types/providers";

export async function loadProviderRemoval(id: string): Promise<ProviderRemovalPreview> {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  if (!id) throw new Error("MISSING_ID");
  const plan = await providerRemovalPlan(id);
  const canDeleteModels =
    hasPerm(session.permissions, PERMISSIONS.MODELS_MANAGE) && plan.emptyGroups.length > 0 && plan.emptyGroups.length <= MAX_BULK_MODELS;
  return { ...plan, canDeleteModels, references: canDeleteModels ? await groupReferences(plan.emptyGroups) : null };
}
