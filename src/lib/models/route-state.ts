import type { RouteState } from "@/types/models";

export function routeState(providersEnabled: readonly boolean[]): RouteState {
  if (!providersEnabled.length) return "none";
  return providersEnabled.some(Boolean) ? "usable" : "paused";
}
