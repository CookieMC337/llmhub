import { Card, Chip } from "@heroui/react";
import { useFormatter, useTranslations } from "next-intl";
import { useLiveConnected, useLiveUsageToday } from "@/lib/hooks/use-live";
import type { UsageToday } from "@/types/live";
import UsageMetrics from "./usage-metrics";

export default function TodayCard({ seed }: { seed: UsageToday | null }) {
  const t = useTranslations("Usage");
  const format = useFormatter();
  const today = useLiveUsageToday(seed);
  const live = useLiveConnected();
  if (!today) return null;

  return (
    <Card className="mb-5 gap-4">
      <Card.Header className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <Card.Title>{t("today.title")}</Card.Title>
          <Card.Description>
            {t("today.description", {
              day: format.dateTime(new Date(`${today.day}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" }),
            })}
          </Card.Description>
        </div>
        {live ? (
          <Chip size="sm" variant="soft" color="success">
            {t("today.live")}
          </Chip>
        ) : null}
      </Card.Header>
      <UsageMetrics
        items={[
          { label: t("metrics.spend"), value: today.spend, format: "money" },
          { label: t("metrics.requests"), value: today.requests },
          { label: t("metrics.errors"), value: today.errors },
          { label: t("metrics.tokens"), value: today.tokens },
        ]}
      />
    </Card>
  );
}
