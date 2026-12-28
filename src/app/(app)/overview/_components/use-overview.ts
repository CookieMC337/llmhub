import { useEffect, useMemo, useState } from "react";
import { liveOverview } from "@/lib/console/overview-view";
import { useActionData } from "@/lib/hooks/use-action-data";
import { useLiveLink, useLiveTopic } from "@/lib/hooks/use-live";
import { recordFallbackPoll } from "@/lib/updates/live-client";
import type { ActionResult } from "@/types/actions";
import type { OverviewPage } from "@/types/console";
import { useConsoleScope } from "../../_components/console-scope";
import { scopeKey } from "../../_components/scope-state";
import { loadOverviewAction } from "../_action";
import { FALLBACK_POLL_MS, overviewRefreshMode, overviewUsageForDay } from "./overview-refresh";

export type OverviewSeed = {
  initialCompanyId: string | null;
  initialResult: ActionResult<OverviewPage>;
};

const consumedSeeds = new WeakSet<OverviewSeed["initialResult"]>();

export function useOverview({ initialCompanyId, initialResult }: OverviewSeed) {
  const { scope, refresh: refreshScope } = useConsoleScope();
  const companyId = scopeKey(scope);
  const {
    data: seed,
    pending,
    error,
    reload,
  } = useActionData(() => loadOverviewAction(companyId), undefined, {
    initialResult: initialCompanyId === companyId && !consumedSeeds.has(initialResult) ? initialResult : undefined,
  });
  useEffect(() => {
    consumedSeeds.add(initialResult);
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) reload();
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, [initialResult, reload]);
  useEffect(() => {
    if (error === "INVALID_SCOPE") refreshScope();
  }, [error, refreshScope]);
  const usage = useLiveTopic("usage", Boolean(seed?.daily));
  const link = useLiveLink();
  const mode = overviewRefreshMode(seed, usage, link);
  const [previous, setPrevious] = useState(() => overviewUsageForDay(seed, usage, null));
  const current = overviewUsageForDay(seed, usage, previous);
  if (current !== previous) setPrevious(current);
  const data = useMemo(() => seed && liveOverview(seed, current), [seed, current]);

  useEffect(() => {
    if (pending || mode === "manual" || mode === "live") return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (mode !== "rollover") recordFallbackPoll("overview");
      reload();
    };
    const timer = setTimeout(refresh, mode === "rollover" && !error ? 0 : FALLBACK_POLL_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pending, mode, error, reload]);

  return { data, pending, error, reload, polling: mode === "polling" };
}
