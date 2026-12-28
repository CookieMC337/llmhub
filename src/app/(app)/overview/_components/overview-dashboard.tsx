"use client";

import { memo } from "react";
import { Button, buttonVariants, Spinner, Tooltip } from "@heroui/react";
import { AppWindow, LayoutDashboard, Radio, RefreshCw } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import PageHeader from "@/components/console/page-header";
import PageStatus, { LoadError } from "@/components/console/page-status";
import { Link } from "@/i18n/routing";
import type { OverviewPage } from "@/types/console";
import OverviewLoading from "../loading";
import ActivityChart from "./activity-chart";
import AttentionList from "./attention-list";
import ConceptCards from "./concept-cards";
import GatewayStats from "./gateway-stats";
import OverviewGrid from "./overview-grid";
import { FALLBACK_POLL_MS } from "./overview-refresh";
import RequestOutcomes from "./request-outcomes";
import SetupChecklist from "./setup-checklist";
import UpdateStatus from "./update-status";
import { useOverview, type OverviewSeed } from "./use-overview";

const OverviewPanels = memo(function OverviewPanels({ data, needsSetup }: { data: OverviewPage; needsSetup: boolean }) {
  const setup = data.steps.length ? <SetupChecklist steps={data.steps} /> : null;
  const activity = data.daily && data.week ? <ActivityChart daily={data.daily} week={data.week} usageHref={data.usageHref} /> : null;
  const hasStats = Boolean(activity || data.keys || data.providers);

  return (
    <>
      {needsSetup ? setup : null}
      <OverviewGrid
        stats={hasStats ? <GatewayStats data={data} /> : null}
        activity={activity}
        outcomes={data.today && data.today.requests > 0 ? <RequestOutcomes today={data.today} logsHref={data.logsHref} /> : null}
        attention={<AttentionList data={data} />}
      />
      <ConceptCards concepts={data.concepts} />
      {!needsSetup ? setup : null}
    </>
  );
});

export default function OverviewDashboard(seed: OverviewSeed) {
  const t = useTranslations("Overview");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const { data, polling, ...state } = useOverview(seed);

  if (!data && state.error) return <PageStatus icon={LayoutDashboard} title={t("title")} subtitle={t("subtitle")} state={state} />;
  if (!data) return <OverviewLoading />;

  const needsSetup = data.steps.some((step) => !step.done);
  const when = format.dateTime(data.at, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "UTC" });

  return (
    <>
      <PageHeader
        icon={LayoutDashboard}
        title={t("title")}
        subtitle={
          <span role="status" className="tabular-nums">
            {state.pending ? <span className="sr-only">{t("refreshing")} </span> : null}
            {t("updated", { when })}
            {polling ? <span className="ml-2 text-warning">{t("polling", { seconds: FALLBACK_POLL_MS / 1000 })}</span> : null}
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Tooltip delay={300} closeDelay={0}>
              <Button variant="secondary" isIconOnly aria-label={tCommon("refresh")} isPending={state.pending} onPress={state.reload}>
                {({ isPending }) => (isPending ? <Spinner color="current" size="sm" /> : <RefreshCw size={16} aria-hidden />)}
              </Button>
              <Tooltip.Content placement="bottom">{tCommon("refresh")}</Tooltip.Content>
            </Tooltip>
            {data.canEmbed ? (
              <Link href="/overview/widgets" className={buttonVariants({ variant: "secondary" })}>
                <AppWindow size={16} aria-hidden />
                <span className="sm:hidden">{t("widgets")}</span>
                <span className="hidden sm:inline">{t("embedWidgets")}</span>
              </Link>
            ) : null}
            {data.logsHref && !needsSetup ? (
              <Link href={`${data.logsHref}?tab=live`} className={buttonVariants()}>
                <Radio size={16} aria-hidden />
                {t("live")}
              </Link>
            ) : null}
          </div>
        }
      />
      <div className="space-y-5" aria-busy={state.pending}>
        <LoadError state={state} />
        <UpdateStatus />
        <OverviewPanels data={data} needsSetup={needsSetup} />
      </div>
    </>
  );
}
