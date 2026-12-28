import { useMemo, useState } from "react";
import { Alert, Button } from "@heroui/react";
import { Activity, AlertTriangle, BarChart3, CircleDollarSign, Coins, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { loadCostExplorerAction } from "../_action";
import EmptyState from "@/components/console/empty-state";
import PageStatus, { LoadError, SectionLoading } from "@/components/console/page-status";
import StatCard from "@/components/console/stat-card";
import type { ColumnSort } from "@/components/console/table-sort";
import { useActionData } from "@/lib/hooks/use-action-data";
import { setSearchParams, useSearchString } from "@/lib/hooks/use-search-param";
import { DEFAULT_USAGE_QUERY, EXPLORER_OTHER_ID, explorerQueryFromSearch, explorerQueryParams, labelKeyOfGroup } from "@/lib/usage/usage-query";
import { SYSTEM_SLICE, UNASSIGNED_SLICE } from "@/lib/usage/usage-stats";
import type { ExplorerGroupBy, ExplorerQuery, ExplorerSeriesKey } from "@/types/usage";
import ExplorerCharts from "./explorer-charts";
import ExplorerControls from "./explorer-controls";
import ExplorerResults from "./explorer-results";
import { TENANT_FILTERS, usageFilterState } from "./usage-query-view";

export default function ExplorerTab() {
  const t = useTranslations("Usage");
  const search = useSearchString();
  const query = useMemo(() => explorerQueryFromSearch(search ?? ""), [search]);
  const [sort, setSort] = useState<ColumnSort | null>(null);
  const explorer = useActionData(() => loadCostExplorerAction(explorerQueryFromSearch(window.location.search)));
  const { data, pending } = explorer;

  function apply(patch: Partial<ExplorerQuery>) {
    const next = { ...query, ...patch };
    if (next.breakdownBy === next.groupBy) next.breakdownBy = "";
    setSearchParams(explorerQueryParams(next));
    setSort(null);
    explorer.reloadWith(() => loadCostExplorerAction(next));
  }

  if (!data) {
    return <PageStatus state={explorer} layout="charts" />;
  }

  const resetFilters = usageFilterState(query).active ? () => apply({ ...DEFAULT_USAGE_QUERY, days: query.days }) : undefined;
  const dimensionTitle = (dimension: ExplorerGroupBy) => {
    const key = labelKeyOfGroup(dimension);
    return key ? t("explorer.labelDimension", { key }) : t("explorer.dimension", { dimension });
  };
  const displayName = (dimension: ExplorerGroupBy, item: ExplorerSeriesKey) => {
    if (item.id === EXPLORER_OTHER_ID) return t("explorer.other");
    if (item.id === SYSTEM_SLICE) return t("system");
    if (!item.id || item.id === UNASSIGNED_SLICE) {
      return labelKeyOfGroup(dimension) ? t("labels.none") : t("explorer.unassigned", { dimension });
    }
    const tenant = TENANT_FILTERS.find(({ group }) => group === dimension);
    if (tenant) return data.filterOptions.names[item.id] ?? t("deleted", { group: tenant.group });
    return item.label || item.id;
  };

  const errorRate = data.totals.requests > 0 ? data.totals.errors / data.totals.requests : 0;
  const groupTitle = dimensionTitle(data.groupBy);
  const breakdownTitle = data.breakdownBy ? dimensionTitle(data.breakdownBy) : "";
  const metricTitle = t("explorer.metric", { metric: data.metric });
  const chartTitle = data.breakdownBy
    ? t("explorer.breakdownChartTitle", { metric: metricTitle, group: groupTitle, breakdown: breakdownTitle })
    : t("explorer.dailyChartTitle", { metric: metricTitle, group: groupTitle });

  return (
    <div>
      <ExplorerControls data={data} query={query} pending={pending} dimensionTitle={dimensionTitle} onChange={apply} onReset={resetFilters} />
      <LoadError state={explorer} className="mb-5" />
      <div aria-busy={pending} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={CircleDollarSign} label={t("metrics.spend")} value={pending ? null : data.totals.cost} format="money" />
        <StatCard icon={Activity} tone="success" label={t("metrics.requests")} value={pending ? null : data.totals.requests} />
        <StatCard icon={Coins} label={t("metrics.tokens")} value={pending ? null : data.totals.tokens} />
        {data.metric === "cacheSavings" ? (
          <StatCard
            icon={Sparkles}
            tone={data.totals.cacheSavings > 0 ? "success" : "neutral"}
            label={t("explorer.metric", { metric: "cacheSavings" })}
            value={pending ? null : data.totals.cacheSavings}
            format="money"
          />
        ) : (
          <StatCard
            icon={AlertTriangle}
            tone={data.totals.errors > 0 ? "danger" : "neutral"}
            label={t("explorer.errorRate")}
            value={pending ? null : errorRate}
            format="percent"
            hint={pending ? undefined : t("explorer.errorCount", { count: data.totals.errors })}
          />
        )}
      </div>
      {pending ? (
        <div className="mt-5">
          <SectionLoading shape="charts" />
        </div>
      ) : (
        <>
          {data.source === "logs" ? (
            <Alert status="accent" className="mt-5">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>{t("explorer.logSourceTitle")}</Alert.Title>
                <Alert.Description>{t("explorer.logSourceDescription")}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}
          {data.truncated ? (
            <Alert status="warning" className="mt-5">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>{t("explorer.truncatedTitle")}</Alert.Title>
                <Alert.Description>{t("explorer.truncatedDescription", { limit: data.rowCap })}</Alert.Description>
              </Alert.Content>
            </Alert>
          ) : null}
          <ExplorerCharts
            title={chartTitle}
            metric={data.metric}
            seriesMode={data.seriesMode}
            seriesKeys={data.seriesKeys}
            series={data.series}
            labelOfSeriesKey={(item) => displayName(data.breakdownBy ?? data.groupBy, item)}
            labelOfCategory={(point) => displayName(data.groupBy, { id: point.key, label: point.label })}
          />
          {!data.rows.length ? (
            <div className="mt-5">
              <EmptyState
                icon={BarChart3}
                title={t("explorer.emptyTitle")}
                description={t("explorer.emptyDescription")}
                action={
                  resetFilters ? (
                    <Button variant="secondary" onPress={resetFilters}>
                      {t("explorer.resetFilters")}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : null}
        </>
      )}
      <ExplorerResults
        data={pending ? null : data}
        groupTitle={groupTitle}
        breakdownTitle={breakdownTitle}
        displayName={displayName}
        sort={sort}
        onSortChange={setSort}
      />
    </div>
  );
}
