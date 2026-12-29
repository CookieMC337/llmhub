import { routeState } from "@/lib/models/route-state";
import type { ModelGroupView, ProviderOpt, RouteState } from "@/types/models";

export const ALL_ROUTES = "all";
export const ROUTE_FILTERS = [ALL_ROUTES, "none", "paused"] as const;

const PROVIDER_PREFIX = "provider:";

type Routed = Pick<ModelGroupView, "deployments">;

export function groupRouting(group: Routed, providers: readonly Pick<ProviderOpt, "id" | "enabled">[]): RouteState {
  return routeState(group.deployments.map((route) => providers.find((provider) => provider.id === route.providerId)?.enabled !== false));
}

export function routedProviders(groups: readonly Routed[], providers: readonly ProviderOpt[]): { id: string; label: string }[] {
  const used = new Set(groups.flatMap((group) => group.deployments.map((route) => route.providerId)));
  return providers.filter((provider) => used.has(provider.id)).map((provider) => ({ id: PROVIDER_PREFIX + provider.id, label: provider.name }));
}

export function matchesRoute(group: Routed, routing: RouteState, filter: string): boolean {
  if (filter === ALL_ROUTES) return true;
  if (filter.startsWith(PROVIDER_PREFIX)) {
    return group.deployments.some((route) => route.providerId === filter.slice(PROVIDER_PREFIX.length));
  }
  return routing === filter;
}
