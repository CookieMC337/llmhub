"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { buttonVariants, Card, Separator, Skeleton, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { ArrowRight, CalendarDays, ChartNoAxesCombined } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import { Link } from "@/i18n/routing";
import type { OverviewDay, OverviewTotals } from "@/types/console";

const METRICS = ["requests", "spend", "tokens"] as const;
const ActivityPlot = dynamic(() => import("./activity-plot"), { loading: () => null });

export default function ActivityChart({ daily, week, usageHref }: { daily: OverviewDay[]; week: OverviewTotals; usageHref: string | null }) {
  const t = useTranslations("Overview.activity");
  const format = useFormatter();
  const [metric, setMetric] = useState<(typeof METRICS)[number]>("requests");
  const details = usageHref ? (
    <Link href={`${usageHref}?days=7`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
      {t("details")}
      <ArrowRight size={14} aria-hidden />
    </Link>
  ) : null;

  if (!daily.length || (!week.requests && !week.spend && !week.tokens)) {
    return <EmptyState icon={ChartNoAxesCombined} title={t("empty")} description={t("emptyHint")} action={details} />;
  }

  const range = format.dateTimeRange(Date.parse(daily[0].day), Date.parse(daily[daily.length - 1].day), "utcDay");
  const peak = daily.reduce((highest, day) => (day[metric] > highest[metric] ? day : highest));

  return (
    <Card render={(props) => <section {...props} />} aria-label={t("title")} className="@container min-w-0 gap-4">
      <Card.Header className="items-start justify-between gap-3 @md:flex-row">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Card.Title>{t("title")}</Card.Title>
            <span className="inline-flex items-center gap-1.5 text-xs text-muted">
              <CalendarDays size={14} aria-hidden />
              {t("range", { range })}
            </span>
          </div>
          <p role="status" className="break-words text-sm text-muted">
            {t.rich(`total.${metric}`, {
              total: week[metric],
              value: (chunks) => <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">{chunks}</span>,
            })}
          </p>
        </div>
        <ToggleButtonGroup
          size="sm"
          selectionMode="single"
          disallowEmptySelection
          aria-label={t("metric")}
          selectedKeys={[metric]}
          onSelectionChange={(keys) => {
            const next = METRICS.find((item) => keys.has(item));
            if (next) setMetric(next);
          }}
        >
          {METRICS.map((item, index) => (
            <ToggleButton key={item} id={item}>
              {index > 0 ? <ToggleButtonGroup.Separator /> : null}
              {t(`metrics.${item}`)}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Card.Header>
      <div className="group/plot relative h-48 min-w-0 grow sm:h-52">
        <Skeleton aria-hidden className="absolute inset-0 rounded-xl group-has-[svg]/plot:hidden" />
        <ActivityPlot daily={daily} metric={metric} />
      </div>
      <Separator />
      <Card.Footer className="flex-wrap justify-between gap-3">
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm tabular-nums">
          <div>
            <dt className="text-xs text-muted">{t("average")}</dt>
            <dd className="font-semibold">{format.number(week[metric] / daily.length, metric === "spend" ? "money" : "factor")}</dd>
          </div>
          {peak[metric] > 0 ? (
            <div>
              <dt className="text-xs text-muted">{t("peak", { day: format.dateTime(Date.parse(peak.day), "utcDay") })}</dt>
              <dd className="font-semibold">{format.number(peak[metric], metric === "spend" ? "money" : "integer")}</dd>
            </div>
          ) : null}
        </dl>
        {details}
      </Card.Footer>
    </Card>
  );
}
