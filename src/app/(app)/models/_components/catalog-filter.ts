import type { CatalogFamilyView, CatalogGroupView } from "@/types/model-catalog";
import { hasCapability } from "./capability-view";

export const FILTERS = ["all", "active", "fresh", "missing", "disabled", "unrouted"] as const;

export type Filter = (typeof FILTERS)[number];

export const STANDARD_TAG = "standard";
export const ALL_TAGS = "all";
export const ALL_ROLES = "all";

export function matchesFilter(group: CatalogGroupView, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "unrouted") return group.state !== "missing" && group.routing === "none";
  if (filter === "fresh") return group.state !== "missing" && group.entries.some((entry) => entry.status === "new");
  return group.state === filter;
}

function matchesTag(group: CatalogGroupView, tag: string): boolean {
  if (tag === ALL_TAGS) return true;
  return tag === STANDARD_TAG ? !group.tag : group.tag === tag;
}

function matchesQuery(family: CatalogFamilyView, group: CatalogGroupView, query: string): boolean {
  if (!query) return true;
  return [family.family, family.role, group.alias, group.vendor, group.displayName]
    .concat(group.entries.flatMap((entry) => [entry.upstreamId, entry.providerName]))
    .some((value) => value.toLowerCase().includes(query));
}

export function visibleFamilies(families: CatalogFamilyView[], filter: Filter, tag: string, role: string, capability: string, query: string) {
  return families.flatMap((family) => {
    if (role !== ALL_ROLES && family.role !== role) return [];
    const variants = family.variants.filter(
      (group) =>
        matchesFilter(group, filter) && matchesTag(group, tag) && hasCapability(group, capability) && matchesQuery(family, group, query),
    );
    return variants.length ? [{ ...family, variants }] : [];
  });
}
