import "server-only";

import db from "@/lib/db/prisma";
import { asStringArray } from "@/lib/gateway/core";
import { modelAlias } from "@/lib/gateway/catalog/model-alias";
import { FEATURE_MODELS, featureModel, featureRoles } from "@/lib/models/feature-models";
import type { ModelFeature, ModelReferences } from "@/types/models";

async function featuresUsing(uses: (name: string) => boolean): Promise<ModelFeature[]> {
  const features = [...FEATURE_MODELS.keys()];
  const used = await Promise.all(
    features.map(async (feature) => {
      const models = await Promise.all(featureRoles(feature).map((role) => featureModel(feature, role)));
      return models.some(uses);
    }),
  );
  return features.filter((_, index) => used[index]);
}

export async function groupReferences(aliases: readonly string[]): Promise<ModelReferences> {
  const wanted = new Set(aliases);
  const uses = (name: string) => wanted.has(modelAlias(name));
  const [templates, groups, kickoffs, stores, keys, features] = await Promise.all([
    db.orm.public.ModelTemplate.select("name", "models")
      .orderBy((template) => template.name.asc())
      .all(),
    db.orm.public.ModelGroup.select("alias", "overflowGroup", "fallbackGroups")
      .orderBy((group) => group.alias.asc())
      .all(),
    db.orm.public.AccountRouting.select("kind", "kickoffModel").all(),
    db.orm.public.VectorStore.select("embeddingModel", "rerankModel", "ocrModel").all(),
    db.orm.public.VirtualKey.select("models").all(),
    featuresUsing(uses),
  ]);
  return {
    presets: templates.filter((template) => asStringArray(template.models).some(uses)).map((template) => template.name),
    features,
    kickoffs: kickoffs.filter((routing) => uses(routing.kickoffModel)).map((routing) => routing.kind),
    fallbacks: groups
      .filter((group) => !wanted.has(group.alias) && [group.overflowGroup, ...asStringArray(group.fallbackGroups)].some(uses))
      .map((group) => group.alias),
    keys: keys.filter((key) => asStringArray(key.models).some(uses)).length,
    knowledgeBases: stores.filter((store) => [store.embeddingModel, store.rerankModel, store.ocrModel].some(uses)).length,
  };
}
