import { Card, Separator, Skeleton } from "@heroui/react";
import { TABLE_FROM_LG } from "./row-cards";

const CELL_WIDTHS = ["w-3/4", "w-1/2", "w-2/3", "w-2/5"] as const;
const COLUMNS = [0, 1, 2, 3, 4];

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }, (_, row) => (
        <Skeleton key={row} className="h-12 w-full rounded-xl" />
      ))}
    </div>
  );
}

function LabeledValueSkeleton({ index, compact = false }: { index: number; compact?: boolean }) {
  return (
    <div className="space-y-1.5">
      <Skeleton className={compact ? "h-2.5 w-12 rounded-lg" : "h-2.5 w-16 rounded-lg"} />
      <Skeleton className={`h-3.5 rounded-lg ${CELL_WIDTHS[index % CELL_WIDTHS.length]}`} />
    </div>
  );
}

function DetailsSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((fact) => (
          <LabeledValueSkeleton key={fact} index={fact} />
        ))}
      </div>
      <Skeleton className="h-32 w-full rounded-xl" />
    </div>
  );
}

function RowCardSkeleton() {
  return (
    <Card>
      <Card.Header className="flex-row items-start justify-between gap-3">
        <div className="w-full min-w-0 space-y-2">
          <Skeleton className="h-4 w-1/2 rounded-lg" />
          <Skeleton className="h-3 w-1/3 rounded-lg" />
        </div>
        <Skeleton className="size-8 shrink-0 rounded-lg" />
      </Card.Header>
      <div className="flex gap-1">
        <Skeleton className="h-5 w-16 rounded-2xl" />
        <Skeleton className="h-5 w-20 rounded-2xl" />
      </div>
      <Card.Content>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3">
          {[0, 1, 2, 3].map((cell) => (
            <LabeledValueSkeleton key={cell} index={cell} compact />
          ))}
        </div>
      </Card.Content>
    </Card>
  );
}

export function TableSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 lg:hidden">
        {Array.from({ length: Math.min(rows, 3) }, (_, row) => (
          <RowCardSkeleton key={row} />
        ))}
      </div>
      <Card variant="secondary" className={TABLE_FROM_LG}>
        <div className="flex gap-6 px-4">
          {COLUMNS.map((column) => (
            <Skeleton key={column} className="h-3 flex-1 rounded-lg" />
          ))}
        </div>
        <Card>
          {Array.from({ length: rows }, (_, row) => (
            <div key={row}>
              {row ? <Separator /> : null}
              <div className="flex items-center gap-6 py-3">
                {COLUMNS.map((column) => (
                  <div key={column} className="flex-1 space-y-1.5">
                    <Skeleton className={`h-3.5 rounded-lg ${CELL_WIDTHS[(row + column) % CELL_WIDTHS.length]}`} />
                    {column === 0 ? <Skeleton className="h-2.5 w-1/3 rounded-lg" /> : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </Card>
      </Card>
    </>
  );
}

function ChartCardSkeleton() {
  return (
    <Card className="gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-4 w-32 rounded-lg" />
        <Skeleton className="h-3 w-24 rounded-lg" />
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
    </Card>
  );
}

export function ChartsSkeleton() {
  return (
    <div className="space-y-5">
      <ChartCardSkeleton />
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <ChartCardSkeleton />
        </div>
        <div className="lg:col-span-2">
          <ChartCardSkeleton />
        </div>
      </div>
    </div>
  );
}

export const SECTION_SKELETONS = {
  list: ListSkeleton,
  details: DetailsSkeleton,
  table: TableSkeleton,
  charts: ChartsSkeleton,
};
