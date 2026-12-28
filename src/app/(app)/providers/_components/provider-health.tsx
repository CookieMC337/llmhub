"use client";

import { useEffect, useState } from "react";
import { Button, Card, Chip, Label, ListBox, Select, Spinner, Switch, Table } from "@heroui/react";
import { Activity, CircleCheck, HeartPulse, RefreshCw, Send, Snowflake, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import SubscriptionBadge from "@/components/console/subscription-badge";
import { isSignInKind } from "@/lib/gateway/upstreams/provider-kinds";
import { LoadError, PageLoading } from "@/components/console/page-status";
import StatCard from "@/components/console/stat-card";
import RowCard, { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { columnSort, descriptorOf, sortByColumn, type ColumnSort, type SortValue } from "@/components/console/table-sort";
import { Link } from "@/i18n/routing";
import { setSearchParams } from "@/lib/hooks/use-search-param";
import { useActionData } from "@/lib/hooks/use-action-data";
import type { DeploymentHealthView } from "@/types/provider-health";
import { loadProviderHealthAction } from "../_action";
import ResetCooldown from "./reset-cooldown";

const WINDOWS = [5, 15, 60] as const;
const DEFAULT_WINDOW = 15;
const POLL_MS = 15_000;

type RouteState = "cooling" | "degraded" | "healthy" | "idle";

function routeState(row: DeploymentHealthView): RouteState {
  if (row.cooldownUntil) return "cooling";
  if (row.failures) return "degraded";
  if (row.attempts) return "healthy";
  return "idle";
}

const STATE_COLOR = {
  cooling: "warning",
  degraded: "danger",
  healthy: "success",
  idle: "default",
} as const satisfies Record<RouteState, "warning" | "danger" | "success" | "default">;

function healthSortValue(row: DeploymentHealthView, column: string): SortValue {
  if (column === "model") return row.alias;
  if (column === "provider") return row.account || row.provider || row.kind;
  if (column === "status") return routeState(row);
  if (column === "attempts") return row.attempts;
  if (column === "errorRate") return row.attempts ? row.errorRate : null;
  if (column === "p50") return row.p50;
  if (column === "p95") return row.p95;
  if (column === "trips") return row.trips;
  return null;
}

function sortableColumn(id: string, label: string, rowHeader = false) {
  return (
    <Table.Column allowsSorting id={id} isRowHeader={rowHeader}>
      {({ sortDirection }) => <Table.SortableColumnHeader sortDirection={sortDirection}>{label}</Table.SortableColumnHeader>}
    </Table.Column>
  );
}

export default function ProviderHealth() {
  const t = useTranslations("ProviderHealth");
  const tProviders = useTranslations("Providers");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const [minutes, setMinutes] = useState<number>(DEFAULT_WINDOW);
  const [showIdle, setShowIdle] = useState(false);
  const [sort, setSort] = useState<ColumnSort | null>(null);
  const health = useActionData(() => loadProviderHealthAction(DEFAULT_WINDOW));
  const { setData: setReport, pending, reload } = health;
  const report = health.data?.minutes === minutes ? health.data : null;

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      reload();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [reload]);

  if (!report) {
    return health.error === null ? <PageLoading /> : <LoadError state={health} />;
  }

  const active = report.deployments.filter((row) => row.attempts > 0 || row.cooldownUntil);
  const visible = showIdle ? report.deployments : active;
  const shown = sortByColumn(visible, sort, healthSortValue);
  const cooling = report.deployments.filter((row) => row.cooldownUntil).length;
  const attempts = report.deployments.reduce((sum, row) => sum + row.attempts, 0);
  const failures = report.deployments.reduce((sum, row) => sum + row.failures, 0);
  const latency = (ms: number | null) => (ms === null ? "—" : t("latencyValue", { ms: Math.round(ms) }));
  function onReset(cleared: string[]) {
    const ids = new Set(cleared);
    setReport((current) => ({
      ...current,
      deployments: current.deployments.map((row) => (ids.has(row.id) ? { ...row, cooldownUntil: null, cooldown: null, rejected: false } : row)),
    }));
  }

  const cooldownInfo = (row: DeploymentHealthView) => {
    if (!row.cooldownUntil) return null;
    const detail = row.cooldown;
    return (
      <div className="mt-1 flex min-w-0 flex-col items-start gap-1 text-xs text-muted">
        {detail ? (
          <>
            <span className="text-foreground">
              {t("reason", { reason: detail.reason, status: String(detail.status) })}
              {detail.status && <span className="whitespace-nowrap"> · HTTP {detail.status}</span>}
            </span>
            <span>{t("failedAt", { when: format.dateTime(detail.at, "dateTime") })}</span>
          </>
        ) : null}
        <span>
          {t("ready", {
            rejected: String(!detail && row.rejected),
            when: format.relativeTime(new Date(row.cooldownUntil), new Date(report.generatedAt)),
          })}
        </span>
        {report.canManage && <ResetCooldown row={row} onReset={onReset} />}
      </div>
    );
  };

  function stateChip(row: DeploymentHealthView) {
    const state = routeState(row);
    return (
      <Chip size="sm" variant="soft" color={STATE_COLOR[state]} className="whitespace-nowrap">
        {t("state", { state })}
      </Chip>
    );
  }

  function providerCell(row: DeploymentHealthView) {
    const subscription = isSignInKind(row.kind);
    const id = row.providerId;
    return (
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span>{row.provider || tProviders(subscription ? "kindShort" : "kindName", { kind: row.kind })}</span>
          {subscription ? <SubscriptionBadge /> : null}
        </span>
        {subscription && id ? (
          <Link
            href={`/providers?tab=subscriptions&account=${encodeURIComponent(id)}`}
            prefetch={false}
            onNavigate={(event) => {
              event.preventDefault();
              setSearchParams({ tab: "subscriptions", account: id });
            }}
            className="text-xs break-words text-accent"
          >
            {row.account || t("account", { id: id.slice(-8) })}
          </Link>
        ) : null}
      </div>
    );
  }

  function errorRate(row: DeploymentHealthView) {
    return row.attempts ? format.number(row.errorRate, "percent") : "—";
  }

  if (report.deployments.length === 0) {
    return (
      <EmptyState
        icon={HeartPulse}
        title={t("emptyTitle")}
        description={t("empty")}
        action={
          <Link href="/models" className="text-sm font-medium text-accent">
            {t("openModels")}
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <LoadError state={health} />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="min-w-0 flex-1 basis-64 text-sm text-muted">{t("subtitle", { seconds: Math.round(report.cooldownMs / 1000) })}</p>
        <div className="flex w-full flex-wrap items-end gap-2 sm:w-auto">
          <div className="w-full sm:w-48">
            <Select
              selectedKey={String(minutes)}
              onSelectionChange={(key) => {
                const next = Number(key) || DEFAULT_WINDOW;
                if (minutes === next) return;
                setMinutes(next);
                health.reloadWith(() => loadProviderHealthAction(next));
              }}
              aria-label={t("window")}
              fullWidth
            >
              <Label>{t("window")}</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Select.Popover>
                <ListBox aria-label={t("window")}>
                  {WINDOWS.map((n) => (
                    <ListBox.Item key={String(n)} id={String(n)} textValue={t("lastMinutes", { n })}>
                      {t("lastMinutes", { n })}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </div>
          <Button variant="secondary" isPending={pending} onPress={reload}>
            {({ isPending }) => (
              <>
                {isPending ? <Spinner size="sm" color="current" /> : <RefreshCw size={14} aria-hidden />}
                {tCommon("refresh")}
              </>
            )}
          </Button>
        </div>
      </div>

      <div aria-busy={pending} className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard
          icon={Activity}
          tone="accent"
          label={t("metrics.active")}
          value={t("activeValue", { active: report.withTraffic, total: report.deployments.length })}
        />
        <StatCard icon={Snowflake} tone={cooling ? "warning" : "neutral"} label={t("metrics.cooling")} value={cooling} />
        <StatCard icon={Send} tone="accent" label={t("metrics.attempts")} value={attempts} hint={t("backend", { backend: report.backend })} />
        <StatCard
          icon={failures ? TriangleAlert : CircleCheck}
          tone={failures ? "danger" : "success"}
          label={t("metrics.errorRate")}
          value={attempts ? failures / attempts : "—"}
          format="percent"
        />
      </div>

      <Card className="gap-4">
        <Card.Header className="flex-row flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <Card.Title>{t("endpoints")}</Card.Title>
            <Card.Description>{t("updated", { n: report.minutes, time: format.dateTime(report.generatedAt, "time") })}</Card.Description>
            <Card.Description>{t("latencyNote")}</Card.Description>
          </div>
          <Switch size="sm" isSelected={showIdle} onChange={setShowIdle}>
            <Switch.Content>
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>{t("showIdle", { n: report.deployments.length - active.length })}</Label>
            </Switch.Content>
          </Switch>
        </Card.Header>
        {visible.length ? (
          <RowCards label={t("endpoints")}>
            {shown.map((row) => (
              <RowCard
                key={row.id}
                variant="secondary"
                title={row.alias}
                description={row.model}
                aside={stateChip(row)}
                details={[
                  { label: t("columns.provider"), value: providerCell(row), wide: true },
                  ...(row.cooldownUntil ? [{ label: tCommon("status"), value: cooldownInfo(row), wide: true }] : []),
                  { label: t("columns.attempts"), value: format.number(row.attempts, "integer") },
                  {
                    label: t("columns.errorRate"),
                    value: <span className={row.failures ? "text-danger" : undefined}>{errorRate(row)}</span>,
                  },
                  { label: t("columns.p50"), value: latency(row.p50) },
                  { label: t("columns.p95"), value: latency(row.p95) },
                  {
                    label: t("columns.trips"),
                    value: <span className={row.trips ? "text-warning" : undefined}>{format.number(row.trips, "integer")}</span>,
                  },
                ]}
              />
            ))}
          </RowCards>
        ) : (
          <p className="py-6 text-center text-sm text-muted lg:hidden">{t("quiet", { n: report.minutes })}</p>
        )}
        <Table className={TABLE_FROM_LG}>
          <Table.ScrollContainer>
            <Table.Content
              aria-label={t("endpoints")}
              className="min-w-4xl"
              sortDescriptor={sort ? descriptorOf(sort) : undefined}
              onSortChange={(descriptor) => setSort(columnSort(descriptor, sort))}
            >
              <Table.Header>
                {sortableColumn("model", t("columns.model"), true)}
                {sortableColumn("provider", t("columns.provider"))}
                {sortableColumn("status", tCommon("status"))}
                {sortableColumn("attempts", t("columns.attempts"))}
                {sortableColumn("errorRate", t("columns.errorRate"))}
                {sortableColumn("p50", t("columns.p50"))}
                {sortableColumn("p95", t("columns.p95"))}
                {sortableColumn("trips", t("columns.trips"))}
              </Table.Header>
              <Table.Body renderEmptyState={() => <p className="py-6 text-center text-sm text-muted">{t("quiet", { n: report.minutes })}</p>}>
                {shown.map((row) => (
                  <Table.Row key={row.id} id={row.id}>
                    <Table.Cell>
                      <div className="font-medium">{row.alias}</div>
                      <div className="text-xs text-muted">{row.model}</div>
                    </Table.Cell>
                    <Table.Cell>{providerCell(row)}</Table.Cell>
                    <Table.Cell>
                      {stateChip(row)}
                      {cooldownInfo(row)}
                    </Table.Cell>
                    <Table.Cell>{format.number(row.attempts, "integer")}</Table.Cell>
                    <Table.Cell className={row.failures ? "text-danger" : undefined}>{errorRate(row)}</Table.Cell>
                    <Table.Cell>{latency(row.p50)}</Table.Cell>
                    <Table.Cell>{latency(row.p95)}</Table.Cell>
                    <Table.Cell className={row.trips ? "text-warning" : undefined}>{format.number(row.trips, "integer")}</Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      </Card>
    </div>
  );
}
