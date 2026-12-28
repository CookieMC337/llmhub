import { useState } from "react";
import { Button, Card, Chip, Disclosure, SearchField, Table } from "@heroui/react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import RowCard, { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { columnSort, descriptorOf, type ColumnSort } from "@/components/console/table-sort";
import { BELOW_LG, useMediaQuery } from "@/lib/hooks/use-media-query";
import type { CostExplorerPayload, ExplorerRow } from "@/types/usage";
import { EXPLORER_COLUMNS, explorerRows, type ExplorerColumn, type ExplorerDisplayName } from "./explorer-rows";

const SEARCH_FROM = 6;

export default function ExplorerResults({
  data,
  displayName,
  groupTitle,
  breakdownTitle,
  sort,
  onSortChange,
}: {
  data: CostExplorerPayload | null;
  displayName: ExplorerDisplayName;
  groupTitle: string;
  breakdownTitle: string;
  sort: ColumnSort | null;
  onSortChange: (sort: ColumnSort) => void;
}) {
  const t = useTranslations("Usage");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const compact = useMediaQuery(BELOW_LG);
  const [searchText, setSearchText] = useState("");
  const [expanded, setExpanded] = useState(() => new Set<string>());

  if (!data?.rows.length) return null;

  const { breakdownBy, source, metric } = data;
  const rows = explorerRows(data, displayName, searchText, sort);
  const expandable = rows.filter(({ children }) => children.length > 0);
  const allExpanded = expandable.length > 0 && expandable.every(({ key }) => expanded.has(key));

  function setOpen(keys: string[], open: boolean) {
    setExpanded((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (open) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  const title = t("explorer.tableTitle");
  const labels = {
    name: groupTitle,
    cost: t("columns.spend"),
    share: t("columns.share"),
    requests: t("metrics.requests"),
    tokens: t("metrics.tokens"),
    errors: t("metrics.errors"),
    cacheSavings: t("columns.savings"),
  };
  const columns = ["name", ...EXPLORER_COLUMNS] as const;

  function formatted(row: ExplorerRow, column: ExplorerColumn) {
    if (column === "cacheSavings" && source !== "rollup") return tCommon("none");
    if (column === "share") return format.number(row.share, "percent");
    if (column === "cost" || column === "cacheSavings") return format.number(row[column], "money");
    return format.number(row[column], "integer");
  }

  function preview(children: ExplorerRow[]) {
    if (!breakdownBy || !children.length) return null;
    return children.slice(0, 3).map((child) => (
      <Chip key={child.id} size="sm" variant="soft">
        {displayName(breakdownBy, child)} · {formatted(child, metric)}
      </Chip>
    ));
  }

  function cells(row: ExplorerRow, muted = false) {
    const tone = muted ? "text-muted tabular-nums" : "tabular-nums";
    return EXPLORER_COLUMNS.map((column) => (
      <Table.Cell key={column} className={column === "errors" && row.errors > 0 ? "text-danger tabular-nums" : tone}>
        {formatted(row, column)}
      </Table.Cell>
    ));
  }

  const details = (row: ExplorerRow) =>
    EXPLORER_COLUMNS.filter((column) => column !== "share" && (column !== "cacheSavings" || source === "rollup")).map((column) => ({
      label: labels[column],
      value: formatted(row, column),
      wide: column === "cacheSavings",
    }));

  return (
    <Card className="mt-5 gap-4">
      <Card.Header className="flex-row flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <Card.Title>{title}</Card.Title>
          <Card.Description>{t("explorer.tableSubtitle", { count: rows.length })}</Card.Description>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {data.rows.length >= SEARCH_FROM || searchText ? (
            <SearchField value={searchText} onChange={setSearchText} aria-label={t("explorer.searchPlaceholder")} className="w-full sm:w-64">
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder={t("explorer.searchPlaceholder")} />
                <SearchField.ClearButton aria-label={tCommon("close")} />
              </SearchField.Group>
            </SearchField>
          ) : null}
          {expandable.length > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() =>
                setOpen(
                  expandable.map(({ key }) => key),
                  !allExpanded,
                )
              }
            >
              {t("explorer.expandAll", { expanded: String(allExpanded) })}
            </Button>
          ) : null}
        </div>
      </Card.Header>
      {!rows.length ? (
        <EmptyState
          icon={Search}
          title={t("explorer.noMatchesTitle")}
          description={t("explorer.noMatchesDescription")}
          action={
            <Button variant="secondary" onPress={() => setSearchText("")}>
              {t("explorer.clearSearch")}
            </Button>
          }
        />
      ) : compact ? (
        <RowCards label={title}>
          {rows.map(({ row, key, name, children }) => (
            <RowCard
              key={key}
              variant="secondary"
              title={name}
              aside={
                <Chip size="sm" variant="soft">
                  {formatted(row, "share")}
                </Chip>
              }
              chips={preview(children)}
              details={details(row)}
              actions={
                breakdownBy && children.length ? (
                  <Disclosure className="w-full" isExpanded={expanded.has(key)} onExpandedChange={(open) => setOpen([key], open)}>
                    <Disclosure.Heading>
                      <Disclosure.Trigger className="flex w-full items-center justify-between gap-2 text-sm font-medium">
                        <span>{t("explorer.showBreakdown", { breakdown: breakdownTitle, count: children.length })}</span>
                        <Disclosure.Indicator />
                      </Disclosure.Trigger>
                    </Disclosure.Heading>
                    <Disclosure.Content>
                      <Disclosure.Body className="space-y-2 pt-3">
                        {children.map((child) => (
                          <Card key={child.id} variant="tertiary" className="gap-2">
                            <div className="flex items-start justify-between gap-2">
                              <span className="min-w-0 text-sm font-medium break-words">{displayName(breakdownBy, child)}</span>
                              <Chip size="sm" variant="soft">
                                {formatted(child, "share")}
                              </Chip>
                            </div>
                            <dl className="grid grid-cols-2 gap-2 text-xs">
                              {details(child).map(({ label, value, wide }) => (
                                <div key={label} className={wide ? "col-span-2" : undefined}>
                                  <dt className="text-muted">{label}</dt>
                                  <dd className="tabular-nums">{value}</dd>
                                </div>
                              ))}
                            </dl>
                          </Card>
                        ))}
                      </Disclosure.Body>
                    </Disclosure.Content>
                  </Disclosure>
                ) : undefined
              }
            />
          ))}
        </RowCards>
      ) : (
        <Table aria-label={title} className={TABLE_FROM_LG}>
          <Table.ScrollContainer>
            <Table.Content
              aria-label={title}
              className="min-w-[48rem]"
              sortDescriptor={sort ? descriptorOf(sort) : undefined}
              onSortChange={(descriptor) => onSortChange(columnSort(descriptor, sort))}
            >
              <Table.Header>
                {columns.map((id) => (
                  <Table.Column key={id} id={id} isRowHeader={id === "name"} allowsSorting>
                    {({ sortDirection }) => <Table.SortableColumnHeader sortDirection={sortDirection}>{labels[id]}</Table.SortableColumnHeader>}
                  </Table.Column>
                ))}
              </Table.Header>
              <Table.Body>
                {rows.flatMap(({ row, key, name, children }) => {
                  const open = expanded.has(key) && children.length > 0;
                  const parent = (
                    <Table.Row key={key} id={key}>
                      <Table.Cell>
                        <div className="flex items-start gap-2">
                          {children.length ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              isIconOnly
                              aria-label={t("explorer.expandRow", { expanded: String(open), name })}
                              aria-expanded={open}
                              onPress={() => setOpen([key], !open)}
                            >
                              {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                            </Button>
                          ) : null}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={row.label ? "font-medium break-words" : "text-muted break-words"}>{name}</span>
                              {children.length ? (
                                <Chip size="sm" variant="soft">
                                  {t("explorer.breakdownCount", { count: children.length })}
                                </Chip>
                              ) : null}
                            </div>
                            {children.length && !open ? <div className="flex flex-wrap gap-1">{preview(children)}</div> : null}
                          </div>
                        </div>
                      </Table.Cell>
                      {cells(row)}
                    </Table.Row>
                  );
                  if (!open || !breakdownBy) return [parent];
                  return [
                    parent,
                    ...children.map((child) => {
                      const id = `${key}:${child.id}`;
                      return (
                        <Table.Row key={id} id={id} className="bg-default/40">
                          <Table.Cell>
                            <span className="block pl-8 text-sm text-muted break-words">{displayName(breakdownBy, child)}</span>
                          </Table.Cell>
                          {cells(child, true)}
                        </Table.Row>
                      );
                    }),
                  ];
                })}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </Card>
  );
}
