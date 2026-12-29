import { CAPABILITIES, modelCapabilities } from "@/lib/models/capabilities";
import type { CatalogFamilyView, CatalogGroupView } from "@/types/model-catalog";
import type { Capability, ModelCapabilities } from "@/types/model-capabilities";
import type { ModelGroupView, ProviderOpt } from "@/types/models";

export const ALL_CAPABILITIES = "all";
const NAMED_ROLES: ReadonlySet<string> = new Set(["chat", "embedding", "rerank", "media"]);

export function hasCapability({ capabilities }: Pick<CatalogGroupView, "capabilities">, wanted: string): boolean {
  if (wanted === ALL_CAPABILITIES) return true;
  return [...capabilities.reported, ...capabilities.guessed].some((capability) => capability === wanted);
}

export function offeredCapabilities(families: readonly CatalogFamilyView[]): Capability[] {
  const variants = families.flatMap((family) => family.variants);
  return CAPABILITIES.filter((capability) => variants.some((variant) => hasCapability(variant, capability)));
}

export function roleNeedsChip(family: CatalogFamilyView): boolean {
  if (family.role === "chat") return false;
  const { reported, guessed } = family.variants[0]!.capabilities;
  return !NAMED_ROLES.has(family.role) || reported.length + guessed.length === 0;
}

export function routedCapabilities(group: ModelGroupView, providers: readonly ProviderOpt[]): ModelCapabilities | null {
  const flags = group.deployments.map((deployment) =>
    deployment.providerId ? providers.find((provider) => provider.id === deployment.providerId)?.capabilities?.[deployment.model] : {},
  );
  const known = flags.filter((item) => item !== undefined);
  if (!known.length || known.length < flags.length) return null;
  return modelCapabilities(known, [...group.deployments.map((deployment) => deployment.model), group.alias, group.displayName]);
}

export function durationRange(durations: readonly number[]): { min: number; max: number } | null {
  const [min] = durations;
  const max = durations.at(-1);
  if (min === undefined || max === undefined || durations.length < 3) return null;
  return max - min === durations.length - 1 ? { min, max } : null;
}
