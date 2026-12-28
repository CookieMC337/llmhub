"use client";

import { Card, Chip, Disclosure, Separator } from "@heroui/react";
import { ArrowRight, CircleCheck, OctagonAlert, Plug, Wallet } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { Link } from "@/i18n/routing";
import { ATTENTION_LIMIT, BUDGET_WARN_RATIO } from "@/lib/console/overview-view";
import type { OverviewAttention, OverviewPage } from "@/types/console";

const VISIBLE_ALERTS = 2;

function AttentionRow({ item }: { item: OverviewAttention }) {
  const t = useTranslations("Overview.attention");

  function details(alert: OverviewAttention) {
    if (alert.kind === "budget") {
      const reached = alert.ratio >= 1;
      return {
        icon: Wallet,
        urgent: reached,
        title: t("budget", { target: alert.target, name: alert.name }),
        detail: t("budgetUsed", { reached: String(reached), ratio: alert.ratio }),
      };
    }
    if (alert.kind === "provider") {
      return {
        icon: Plug,
        urgent: alert.cooling,
        title: alert.name,
        detail: t("provider", { cooling: String(alert.cooling), failures: alert.failures }),
      };
    }
    return {
      icon: OctagonAlert,
      urgent: true,
      title: t("errors", { count: alert.count }),
      detail: t("today"),
    };
  }

  const { icon, urgent, title, detail } = details(item);
  const row = (
    <div className="flex items-center gap-3 py-2">
      <IconTile icon={icon} tone={urgent ? "danger" : "warning"} />
      <div className="min-w-0 flex-1 break-words tabular-nums">
        <p className="text-sm font-medium">{title}</p>
        <p className={`text-xs ${urgent ? "text-danger" : "text-warning"}`}>{detail}</p>
      </div>
      {item.href ? <ArrowRight size={16} aria-hidden className="shrink-0 text-muted" /> : null}
    </div>
  );

  return (
    <li>
      <Separator isDecorative elementType="hr" />
      {item.href ? (
        <Link href={item.href} className="block rounded-xl hover:bg-foreground/5 motion-safe:transition-colors">
          {row}
        </Link>
      ) : (
        row
      )}
    </li>
  );
}

function AllClear({ data }: { data: OverviewPage }) {
  const t = useTranslations("Overview.attention");
  const format = useFormatter();
  const checks: string[] = [];
  if (data.keys || data.concepts.some((item) => item.id === "company" && item.href)) {
    checks.push(t("budgets", { ratio: BUDGET_WARN_RATIO }));
  }
  if (data.providers) checks.push(t("providers"));
  if (data.today) checks.push(t("requests"));
  if (!checks.length) return null;
  return (
    <Card render={(props) => <section {...props} />} aria-label={t("empty")} className="justify-center">
      <Card.Header className="flex-row items-start gap-3">
        <IconTile icon={CircleCheck} tone="success" />
        <div className="min-w-0">
          <Card.Title>{t("empty")}</Card.Title>
          <Card.Description>{t("description", { checks: format.list(checks, "enumeration") })}</Card.Description>
        </div>
      </Card.Header>
    </Card>
  );
}

export default function AttentionList({ data }: { data: OverviewPage }) {
  const t = useTranslations("Overview.attention");
  const items = data.attention;
  if (!items.length) return <AllClear data={data} />;

  const more = items.slice(VISIBLE_ALERTS);
  return (
    <Card render={(props) => <section {...props} />} aria-label={t("title")} className="min-w-0 gap-2">
      <Card.Header className="flex-row flex-wrap items-center justify-between gap-2">
        <Card.Title>{t("title")}</Card.Title>
        <Chip size="sm" variant="soft">
          {t("count", { count: items.length, capped: String(items.length === ATTENTION_LIMIT) })}
        </Chip>
      </Card.Header>
      <ul>
        {items.slice(0, VISIBLE_ALERTS).map((item) => (
          <AttentionRow key={item.id} item={item} />
        ))}
      </ul>
      {more.length > 0 ? (
        <Disclosure>
          <Disclosure.Heading level={4}>
            <Disclosure.Trigger className="flex w-full items-center gap-2 text-sm font-medium text-accent">
              {t("more", { count: more.length })}
              <Disclosure.Indicator />
            </Disclosure.Trigger>
          </Disclosure.Heading>
          <Disclosure.Content>
            <Disclosure.Body>
              <ul>
                {more.map((item) => (
                  <AttentionRow key={item.id} item={item} />
                ))}
              </ul>
            </Disclosure.Body>
          </Disclosure.Content>
        </Disclosure>
      ) : null}
    </Card>
  );
}
