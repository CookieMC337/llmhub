"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Spinner } from "@heroui/react";
import { useTranslations } from "next-intl";
import { LoadError, SectionLoading } from "@/components/console/page-status";
import { StatsSkeleton } from "@/components/console/skeletons";
import { useActionData } from "@/lib/hooks/use-action-data";
import { fetchAction } from "@/lib/http/action-result";
import { CONNECT_STATS_RANGES } from "@/schemas/connect";
import type { ConnectStats, ConnectStatsRange } from "@/types/connect";
import ConnectStatsFigures from "./connect-stats-figures";
import ConnectStatsToggle from "./connect-stats-toggle";
import {
  connectionsKey,
  DEFAULT_STATS_RANGE,
  shownDirection,
  statsDirections,
  usedDirection,
  type StatsConnections,
  type StatsDirection,
} from "./connect-stats-view";

const STATS_TITLE = "connect-stats";

const fetchStats = (days: ConnectStatsRange) => fetchAction<ConnectStats>(`/internal-api/connect/stats?days=${days}`);

type StatsChoice = { range: ConnectStatsRange; direction: StatsDirection | null };

function StatsSection({
  connections,
  directions,
  direction,
  range,
  onChoice,
}: {
  connections: StatsConnections;
  directions: StatsDirection[];
  direction: StatsDirection;
  range: ConnectStatsRange;
  onChoice: Dispatch<SetStateAction<StatsChoice>>;
}) {
  const t = useTranslations("HubConnect");
  const tCommon = useTranslations("Common");
  const stats = useActionData<ConnectStats>(
    () => fetchStats(range),
    (loaded) => onChoice((current) => ({ ...current, direction: current.direction ?? usedDirection(loaded, directions) })),
  );
  const { error, pending, reloadWith } = stats;
  const data = stats.data?.range === range ? stats.data : null;
  const connected: readonly { id: string; label: string }[] = connections[direction];
  const labels = new Map(connected.map(({ id, label }) => [id, label] as const));

  function selectRange(next: ConnectStatsRange) {
    if (next === range) return;
    onChoice((current) => ({ ...current, range: next }));
    reloadWith(() => fetchStats(next));
  }

  return (
    <section aria-labelledby={STATS_TITLE} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <div className="flex items-center gap-2">
            <h2 id={STATS_TITLE} className="text-base font-semibold text-foreground">
              {t("stats.title")}
            </h2>
            {data && pending ? <Spinner size="sm" aria-label={tCommon("loading")} /> : null}
          </div>
          <p className="text-sm text-muted">{t("stats.description")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && directions.length > 1 ? (
            <ConnectStatsToggle
              label={t("stats.direction")}
              options={directions}
              selected={direction}
              labelOf={(option) => t(`${option}.title`)}
              onSelect={(next) => onChoice((current) => ({ ...current, direction: next }))}
            />
          ) : null}
          <ConnectStatsToggle
            label={t("stats.range")}
            options={CONNECT_STATS_RANGES}
            selected={range}
            labelOf={(days) => t("stats.days", { days })}
            onSelect={selectRange}
          />
        </div>
      </div>
      <LoadError state={stats} title={t("stats.loadFailed")} />
      {data ? (
        <div aria-busy={pending}>
          <ConnectStatsFigures stats={data} direction={direction} labels={labels} />
        </div>
      ) : error === null ? (
        <div className="space-y-3">
          <StatsSkeleton count={4} />
          <SectionLoading shape="charts" />
        </div>
      ) : null}
    </section>
  );
}

export default function ConnectStatsSection({ shares, links }: StatsConnections) {
  const [choice, setChoice] = useState<StatsChoice>({ range: DEFAULT_STATS_RANGE, direction: null });
  const connections = { shares, links };
  const directions = statsDirections(connections);
  const direction = shownDirection(choice.direction, directions);
  if (!direction) return null;
  return (
    <StatsSection
      key={connectionsKey(connections)}
      connections={connections}
      directions={directions}
      direction={direction}
      range={choice.range}
      onChoice={setChoice}
    />
  );
}
