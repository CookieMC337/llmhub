import { useState } from "react";
import { Card, Table } from "@heroui/react";
import { useFormatter, useTranslations } from "next-intl";
import RowCard, { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { columnSort, descriptorOf, sortByColumn, type ColumnSort } from "@/components/console/table-sort";
import { BELOW_LG, useMediaQuery } from "@/lib/hooks/use-media-query";
import type { NumberFormatName } from "@/i18n/formats";
import type { SliceRow } from "@/types/usage";

type BreakdownProps = { rows: SliceRow[] | null } & (
  | { kind: "label"; labelKey: string; spend: number }
  | { kind: "model" }
  | { kind: "cache"; projectName: (id: string) => string }
);

type Metric = {
  id: string;
  label: string;
  format: NumberFormatName;
  value: (row: SliceRow) => number;
  wide?: boolean;
};

export default function UsageBreakdown(props: BreakdownProps) {
  const t = useTranslations("Usage");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const compact = useMediaQuery(BELOW_LG);
  const [sort, setSort] = useState<ColumnSort | null>(null);
  const { rows } = props;

  if (!rows || (!rows.length && props.kind !== "label")) return null;

  const prompt: Metric = { id: "prompt", label: t("columns.prompt"), format: "integer", value: (row) => row.prompt };
  const spend: Metric = { id: "spend", label: t("columns.spend"), format: "money", value: (row) => row.spend, wide: true };
  const completion: Metric = { id: "completion", label: t("columns.completion"), format: "integer", value: (row) => row.completion };
  let title: string;
  let nameLabel: string;
  let metrics: Metric[];
  switch (props.kind) {
    case "label":
      title = t("labels.byLabel", { key: props.labelKey });
      nameLabel = t("labels.value");
      metrics = [
        spend,
        { id: "share", label: t("columns.share"), format: "percent", value: (row) => (props.spend > 0 ? row.spend / props.spend : 0) },
        { id: "requests", label: t("metrics.requests"), format: "integer", value: (row) => row.requests ?? 0 },
        prompt,
        completion,
      ];
      break;
    case "model":
      title = t("pdf.byModel");
      nameLabel = t("columns.name");
      metrics = [spend, prompt, completion];
      break;
    case "cache":
      title = t("cache.byProject");
      nameLabel = t("group.project");
      metrics = [
        prompt,
        { id: "cacheRead", label: t("columns.cacheRead"), format: "integer", value: (row) => row.cacheRead ?? 0 },
        { id: "cacheWrite", label: t("columns.cacheWrite"), format: "integer", value: (row) => row.cacheWrite ?? 0 },
        { id: "hitRate", label: t("columns.hitRate"), format: "percent", value: (row) => (row.prompt ? (row.cacheRead ?? 0) / row.prompt : 0) },
        { id: "savings", label: t("columns.savings"), format: "money", value: (row) => row.cacheSavings ?? 0 },
      ];
  }

  const nameOf = (row: SliceRow) => (props.kind === "cache" ? props.projectName(row.name) : row.name);
  const emptyName = props.kind === "label" ? t("labels.none") : tCommon("none");
  const sortMetric = metrics.find((metric) => metric.id === sort?.column);
  const sorted = sortByColumn(rows, sort, (row) => (sortMetric ? sortMetric.value(row) : nameOf(row) || null));
  const columns = [{ id: "name", label: nameLabel }, ...metrics];
  return (
    <Card className="mt-5 gap-4">
      <Card.Header>
        <Card.Title>{title}</Card.Title>
        {props.kind === "label" ? <Card.Description>{t("labels.byLabelHint")}</Card.Description> : null}
      </Card.Header>
      {!rows.length ? (
        <Card.Description>{t("labels.noData")}</Card.Description>
      ) : compact ? (
        <RowCards label={title}>
          {sorted.map((row) => (
            <RowCard
              key={row.name}
              variant="secondary"
              title={nameOf(row) || emptyName}
              details={metrics.map(({ label, format: style, value, wide }) => ({
                label,
                value: format.number(value(row), style),
                wide,
              }))}
            />
          ))}
        </RowCards>
      ) : (
        <Table aria-label={title} className={TABLE_FROM_LG}>
          <Table.ScrollContainer>
            <Table.Content
              aria-label={title}
              sortDescriptor={sort ? descriptorOf(sort) : undefined}
              onSortChange={(descriptor) => setSort(columnSort(descriptor, sort))}
            >
              <Table.Header>
                {columns.map(({ id, label }) => (
                  <Table.Column key={id} id={id} isRowHeader={id === "name"} allowsSorting>
                    {({ sortDirection }) => <Table.SortableColumnHeader sortDirection={sortDirection}>{label}</Table.SortableColumnHeader>}
                  </Table.Column>
                ))}
              </Table.Header>
              <Table.Body>
                {sorted.map((row) => (
                  <Table.Row key={row.name} id={`row:${row.name}`}>
                    <Table.Cell>
                      <span className={row.name ? "break-words" : "text-muted"}>{nameOf(row) || emptyName}</span>
                    </Table.Cell>
                    {metrics.map((metric) => (
                      <Table.Cell key={metric.id} className="tabular-nums">
                        {format.number(metric.value(row), metric.format)}
                      </Table.Cell>
                    ))}
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </Card>
  );
}
