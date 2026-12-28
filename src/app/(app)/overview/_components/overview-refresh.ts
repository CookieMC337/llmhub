import type { OverviewPage } from "@/types/console";
import type { UsageToday } from "@/types/live";
import type { LiveLink } from "@/types/updates";

export const FALLBACK_POLL_MS = 30_000;

export function overviewUsageForDay(seed: OverviewPage | null, usage: UsageToday | null, previous: UsageToday | null) {
  const day = seed?.daily?.at(-1)?.day;
  if (!seed || !day || !usage) return null;
  const current = usage.day > day ? previous : usage;
  return current?.day === day && current.at > seed.at ? current : null;
}

export function overviewRefreshMode(seed: OverviewPage | null, usage: UsageToday | null, link: LiveLink | "unsupported") {
  const day = seed?.daily?.at(-1)?.day;
  if (!seed || !day) return "manual";
  if (usage && usage.day > day && usage.at > seed.at) return "rollover";
  if (link === "open" && usage?.day === day) return "live";
  return link === "lost" || link === "unsupported" ? "polling" : "connecting";
}
