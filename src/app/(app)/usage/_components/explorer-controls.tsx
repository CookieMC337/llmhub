import { Button, Card } from "@heroui/react";
import { useTranslations } from "next-intl";
import { EXPLORER_METRICS } from "@/lib/usage/usage-query";
import type { CostExplorerPayload, ExplorerGroupBy, ExplorerQuery } from "@/types/usage";
import UsageFilters from "./usage-filters";
import UsageSelect from "./usage-select";

const NO_BREAKDOWN = "__none__";

export default function ExplorerControls({
  data,
  query,
  pending,
  dimensionTitle,
  onChange,
  onReset,
}: {
  data: CostExplorerPayload;
  query: ExplorerQuery;
  pending: boolean;
  dimensionTitle: (dimension: ExplorerGroupBy) => string;
  onChange: (patch: Partial<ExplorerQuery>) => void;
  onReset?: () => void;
}) {
  const t = useTranslations("Usage");
  const dimensions = new Set<ExplorerGroupBy>(data.availableDimensions);
  for (const key of data.labelKeys) dimensions.add(`label:${key}`);
  dimensions.add(data.groupBy);
  if (data.breakdownBy) dimensions.add(data.breakdownBy);
  const items = Array.from(dimensions, (id) => ({ id, label: dimensionTitle(id) }));
  const selection = pending ? query : data;
  const groupBy = dimensions.has(selection.groupBy) ? selection.groupBy : data.groupBy;
  const breakdownBy =
    selection.breakdownBy && selection.breakdownBy !== groupBy && dimensions.has(selection.breakdownBy) ? selection.breakdownBy : NO_BREAKDOWN;

  return (
    <Card className="mb-5 gap-4">
      <Card.Header className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Card.Title>{t("explorer.controlsTitle")}</Card.Title>
          <Card.Description>{t("explorer.controlsDescription")}</Card.Description>
        </div>
        {onReset ? (
          <Button size="sm" variant="secondary" onPress={onReset}>
            {t("explorer.resetFilters")}
          </Button>
        ) : null}
      </Card.Header>
      <UsageFilters
        query={query}
        options={data.filterOptions}
        companyView={data.companyView}
        labelKeys={data.labelKeys}
        onChange={onChange}
        dimensions={
          <>
            <UsageSelect label={t("explorer.groupBy")} value={groupBy} items={items} onChange={(groupBy) => onChange({ groupBy })} />
            <UsageSelect<ExplorerGroupBy | typeof NO_BREAKDOWN>
              label={t("explorer.breakdownBy")}
              value={breakdownBy}
              items={[{ id: NO_BREAKDOWN, label: t("explorer.noBreakdown") }, ...items.filter((item) => item.id !== groupBy)]}
              onChange={(id) => onChange({ breakdownBy: id === NO_BREAKDOWN ? "" : id })}
            />
            <UsageSelect
              label={t("explorer.metricLabel")}
              value={selection.metric}
              items={EXPLORER_METRICS.map((id) => ({ id, label: t("explorer.metric", { metric: id }) }))}
              onChange={(metric) => onChange({ metric })}
            />
          </>
        }
      />
    </Card>
  );
}
