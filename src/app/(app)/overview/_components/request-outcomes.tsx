import { buttonVariants, Card, Skeleton } from "@heroui/react";
import { ArrowRight } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { Link } from "@/i18n/routing";
import type { OverviewTotals } from "@/types/console";

const OutcomeRing = dynamic(() => import("./outcome-ring"), {
  loading: () => <Skeleton className="size-27 rounded-full" />,
});

export default function RequestOutcomes({ today, logsHref }: { today: OverviewTotals; logsHref: string | null }) {
  const t = useTranslations("Overview.outcomes");
  const format = useFormatter();
  const succeeded = Math.max(0, today.requests - today.errors);
  const rate = format.number(succeeded / today.requests, "percent");
  const outcomes = [
    { name: t("succeeded"), value: succeeded, fill: "var(--success)", dot: "bg-success" },
    { name: t("failed"), value: today.errors, fill: "var(--danger)", dot: "bg-danger" },
  ];

  return (
    <Card render={(props) => <section {...props} />} aria-label={t("title")} className="min-w-0">
      <Card.Header className="flex-row flex-wrap items-center justify-between gap-2">
        <Card.Title>{t("title")}</Card.Title>
        {logsHref ? (
          <Link href={logsHref} className={buttonVariants({ size: "sm", variant: "ghost" })}>
            {t("logs")}
            <ArrowRight size={14} aria-hidden />
          </Link>
        ) : null}
      </Card.Header>
      <Card.Content className="flex-row flex-wrap items-center gap-5">
        <div className="relative grid place-items-center">
          <div aria-hidden className="size-27">
            <OutcomeRing outcomes={outcomes} />
          </div>
          <p className="absolute text-base font-semibold tabular-nums">
            <span className="sr-only">{t("rate")} </span>
            {rate}
          </p>
        </div>
        <dl className="min-w-0 flex-1 basis-36 space-y-3 text-sm">
          {outcomes.map(({ name, value, dot }) => (
            <div key={name} className="flex flex-wrap items-center justify-between gap-x-3">
              <dt className="flex items-center gap-2 text-muted">
                <span aria-hidden className={`size-2.5 rounded-full ${dot}`} />
                {name}
              </dt>
              <dd className="font-semibold tabular-nums">{format.number(value, "integer")}</dd>
            </div>
          ))}
        </dl>
      </Card.Content>
    </Card>
  );
}
