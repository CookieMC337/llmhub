import { z } from "zod";
import { modelAlias } from "@/lib/gateway/catalog/model-alias";
import type { FeatureModelRole, ModelFeature } from "@/types/models";

export const MODEL_FEATURES = ["mcp_builder", "catalog", "cache", "knowledge", "pii"] as const satisfies readonly ModelFeature[];

export const FEATURE_MODEL_ROLES = ["chat", "jev", "embedding", "ocr", "rerank", "redaction"] as const satisfies readonly FeatureModelRole[];

export const MAX_BULK_MODELS = 1000;

const bulkAliases = z.array(z.string().trim().min(1).max(200).transform(modelAlias)).max(MAX_BULK_MODELS);

function unique(aliases: string[]): string[] {
  return [...new Set(aliases)];
}

export const bulkModelsSchema = z.object({ aliases: bulkAliases.min(1).transform(unique) });

export const providerRemovalSchema = z.object({ models: bulkAliases.transform(unique).default([]) });

export const bulkModelsEnabledSchema = bulkModelsSchema.extend({ enabled: z.boolean() });

export const featureModelTestSchema = z.object({
  feature: z.enum(MODEL_FEATURES),
  role: z.enum(FEATURE_MODEL_ROLES),
  model: z.string().trim().max(200).transform(modelAlias).default(""),
});
