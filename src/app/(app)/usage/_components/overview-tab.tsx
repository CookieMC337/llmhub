import { useMemo } from "react";
import { buttonVariants, Card } from "@heroui/react";
import { Activity, AlertTriangle, Ban, CircleDollarSign, Coins, Download, Gauge, Timer } from "lucide-react";
import { useTranslations } from "next-intl";
import { loadUsageAction, loadUsageTodayAction } from "../_action";
import { useActionData } from "@/lib/hooks/use-action-data";
import { setSearchParams, useSearchString } from "@/lib/hooks/use-search-param";
import { usageQueryFromSearch, usageQueryParams } from "@/lib/usage/usage-query";
import { SYSTEM_SLICE, UNASSIGNED_SLICE } from "@/lib/usage/usage-stats";
import PageStatus, { LoadError, SectionLoading } from "@/components/console/page-status";
import StatCard from "@/components/console/stat-card";
import type { UsageQuery, SliceRow } from "@/types/usage";
import MarginCard from "./margin-card";
import TodayCard from "./today-card";
import UsageBreakdown from "./usage-breakdown";
import UsageCharts from "./usage-charts";
import UsageFilters from "./usage-filters";
import UsageMetrics from "./usage-metrics";
import { usageExportLinks, usageFilterState, type TenantGroup } from "./usage-query-view";

export default function OverviewTab() {
  const t = useTranslations("Usage");
  const search = useSearchString();
  const query = useMemo(() => usageQueryFromSearch(search ?? ""), [search]);
  const usage = useActionData(() => loadUsageAction(usageQueryFromSearch(window.location.search)));
  const { data: stats, pending } = usage;
  const todaySeed = useActionData(loadUsageTodayAction);

  function apply(patch: Partial<UsageQuery>) {
    const next = { ...query, ...patch };
    setSearchParams(usageQueryParams(next));
    usage.reloadWith(() => loadUsageAction(next));
  }

  if (!stats) {
    return <PageStatus state={usage} layout="charts" />;
  }

  const links = usageExportLinks(query);
  const label = (group: TenantGroup, id: string) => {
    if (id === UNASSIGNED_SLICE) return "";
    if (id === SYSTEM_SLICE) return t("system");
    return stats.names[id] ?? t("deleted", { group });
  };
  const named = (group: TenantGroup, rows: SliceRow[]) => rows.map((row) => ({ ...row, name: label(group, row.name) }));

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-end gap-2">
        <a href={pending ? undefined : links.pdf} aria-disabled={pending} className={buttonVariants({ variant: "secondary" })}>
          <Download size={14} aria-hidden />
          {t("exportPdf")}
        </a>
        <a href={links.chargeback} className={buttonVariants({ variant: "secondary" })}>
          <Download size={14} aria-hidden />
          {t("chargeback")}
        </a>
      </div>
      <UsageFilters query={query} options={stats} companyView={stats.companyView} labelKeys={stats.labelKeys} onChange={apply} />
      <LoadError state={usage} className="mb-5" />
      {usageFilterState(query).narrowed ? null : <TodayCard seed={todaySeed.data} />}
      {!pending ? (
        <p className="sr-only">
          {t("summary", {
            spend: stats.spend,
            count: stats.count,
            errors: stats.errors,
          })}
        </p>
      ) : null}
      <div aria-busy={pending} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={CircleDollarSign} label={t("metrics.spend")} value={pending ? null : stats.spend} format="money" />
        <StatCard icon={Coins} label={t("metrics.tokens")} value={pending ? null : stats.tokens} />
        <StatCard icon={Activity} tone="success" label={t("metrics.requests")} value={pending ? null : stats.count} />
        <StatCard
          icon={AlertTriangle}
          tone={stats.errors > 0 ? "danger" : "neutral"}
          label={t("metrics.errors")}
          value={pending ? null : stats.errors}
        />
      </div>
      <div aria-busy={pending} className="mt-3 grid gap-3 sm:grid-cols-3">
        <StatCard
          icon={Timer}
          tone="neutral"
          label={t("metrics.latency")}
          value={pending ? null : t("latencyValue", { ms: Math.round(stats.latency) })}
        />
        <StatCard
          icon={Gauge}
          tone="neutral"
          label={t("metrics.p95")}
          value={pending ? null : t("latencyValue", { ms: Math.round(stats.p95Latency) })}
        />
        <StatCard
          icon={Ban}
          tone={stats.rate429 > 0 ? "warning" : "neutral"}
          label={t("metrics.rate429")}
          value={pending ? null : stats.rate429}
        />
      </div>
      <UsageBreakdown kind="label" rows={pending || !stats.labelKey ? null : stats.byLabel} labelKey={stats.labelKey} spend={stats.spend} />
      {pending ? (
        <div className="mt-5">
          <SectionLoading shape="charts" />
        </div>
      ) : (
        <>
          {stats.purchase === null ? null : (
            <MarginCard
              companyView={stats.companyView}
              chargeback={stats.chargeback}
              names={stats.names}
              purchase={stats.purchase}
              sale={stats.spend}
            />
          )}
          <UsageCharts
            daily={stats.daily}
            byModel={stats.byModel}
            byTeam={named("team", stats.byTeam)}
            byOrg={stats.companyView ? [] : named("org", stats.byOrg)}
            byProject={named("project", stats.byProject)}
            byMember={named("member", stats.byMember)}
            healthByModel={stats.healthByModel}
            requests={stats.count}
            errors={stats.errors}
          />
        </>
      )}
      <UsageBreakdown kind="model" rows={pending ? null : stats.byModel} />
      {!pending ? (
        <Card className="mt-5 gap-4">
          <Card.Header>
            <Card.Title>{t("cache.title")}</Card.Title>
            <Card.Description>{t("cache.description")}</Card.Description>
          </Card.Header>
          {stats.cacheRead || stats.cacheWrite ? (
            <UsageMetrics
              items={[
                { label: t("columns.hitRate"), value: stats.cacheHitRate, format: "percent" },
                { label: t("columns.cacheRead"), value: stats.cacheRead },
                { label: t("columns.cacheWrite"), value: stats.cacheWrite },
                { label: t("columns.savings"), value: stats.cacheSavings, format: "money" },
              ]}
            />
          ) : (
            <Card.Description>{t("cache.empty")}</Card.Description>
          )}
        </Card>
      ) : null}
      <UsageBreakdown kind="cache" rows={pending ? null : stats.cacheByProject} projectName={(id) => label("project", id)} />
    </div>
  );
}
