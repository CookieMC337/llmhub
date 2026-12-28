import type { ReactNode } from "react";
import { Table } from "@heroui/react";
import { useTranslations } from "next-intl";
import { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { columnSort, descriptorOf, sortByColumn, type ColumnSort, type SortValue } from "@/components/console/table-sort";
import { WindowedList } from "./windowed-list";

type LogRowsProps<T> = {
  label: string;
  rows: readonly T[];
  columns: { id: string; value: (row: T) => SortValue }[];
  sort: ColumnSort | null;
  onSort: (sort: ColumnSort) => void;
  cardHeight: number;
  rowHeight: number;
  renderCard: (row: T) => ReactNode;
  renderRow: (row: T) => ReactNode;
  actions?: boolean;
  className?: string;
};

export default function LogRows<T extends { id: string }>({
  label,
  rows,
  columns,
  sort,
  onSort,
  cardHeight,
  rowHeight,
  renderCard,
  renderRow,
  actions,
  className,
}: LogRowsProps<T>) {
  const t = useTranslations("Logs.columns");
  const tCommon = useTranslations("Common");
  const column = sort && columns.find(({ id }) => id === sort.column);
  const items = column ? sortByColumn(rows, sort, column.value) : rows;
  return (
    <>
      <RowCards label={label}>
        <WindowedList className="contents" items={items} itemKey={(row) => row.id} estimatePx={cardHeight} render={renderCard} />
      </RowCards>
      <Table aria-label={label} className={TABLE_FROM_LG}>
        <Table.ScrollContainer>
          <Table.Content
            aria-label={label}
            className={className}
            sortDescriptor={sort ? descriptorOf(sort) : undefined}
            onSortChange={(descriptor) => onSort(columnSort(descriptor, sort))}
          >
            <Table.Header>
              {columns.map(({ id }, index) => (
                <Table.Column key={id} isRowHeader={index === 0} allowsSorting id={id}>
                  {({ sortDirection }) => <Table.SortableColumnHeader sortDirection={sortDirection}>{t(id)}</Table.SortableColumnHeader>}
                </Table.Column>
              ))}
              {actions ? (
                <Table.Column>
                  <span className="sr-only">{tCommon("actions")}</span>
                </Table.Column>
              ) : null}
            </Table.Header>
            <Table.Body>
              <WindowedList
                items={items}
                itemKey={(row) => row.id}
                estimatePx={rowHeight}
                tableColumns={columns.length + (actions ? 1 : 0)}
                render={renderRow}
              />
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </>
  );
}
