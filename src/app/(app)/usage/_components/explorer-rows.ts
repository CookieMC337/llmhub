import { sortByColumn, type ColumnSort } from "@/components/console/table-sort";
import type { CostExplorerPayload, ExplorerGroupBy, ExplorerSeriesKey } from "@/types/usage";

export const EXPLORER_COLUMNS = ["cost", "share", "requests", "tokens", "errors", "cacheSavings"] as const;
export type ExplorerColumn = (typeof EXPLORER_COLUMNS)[number];
export type ExplorerDisplayName = (dimension: ExplorerGroupBy, item: ExplorerSeriesKey) => string;

export function explorerRows(
  { rows, groupBy, breakdownBy }: Pick<CostExplorerPayload, "rows" | "groupBy" | "breakdownBy">,
  displayName: ExplorerDisplayName,
  search: string,
  sort: ColumnSort | null,
) {
  const term = search.trim().toLowerCase();
  const matches = (id: string, name: string) => name.toLowerCase().includes(term) || id.toLowerCase().includes(term);
  const groups = rows.map((row) => ({
    row,
    key: JSON.stringify([groupBy, breakdownBy, row.id]),
    name: displayName(groupBy, row),
    children: breakdownBy ? (row.children ?? []) : [],
  }));
  const filtered = term
    ? groups.filter(
        ({ row, name, children }) =>
          matches(row.id, name) || (breakdownBy && children.some((child) => matches(child.id, displayName(breakdownBy, child)))),
      )
    : groups;
  const metric = EXPLORER_COLUMNS.find((column) => column === sort?.column);
  return sortByColumn(filtered, sort, ({ row, name }) => (metric ? row[metric] : name));
}
