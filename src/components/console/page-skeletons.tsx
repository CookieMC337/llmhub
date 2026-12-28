import { Card, Skeleton } from "@heroui/react";
import { ChartsSkeleton, TableSkeleton } from "./section-skeletons";
import { CardSkeleton, FieldSkeleton, FiltersSkeleton, StatsSkeleton } from "./skeletons";

function TablePageSkeleton() {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-10 w-full max-w-sm rounded-xl" />
        <Skeleton className="h-10 w-32 rounded-3xl" />
      </div>
      <TableSkeleton />
    </div>
  );
}

function CardGridSkeleton() {
  return (
    <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
      {[0, 1, 2, 3].map((card) => (
        <CardSkeleton key={card} />
      ))}
    </div>
  );
}

function PanelsSkeleton() {
  return (
    <div className="space-y-5">
      {[0, 1].map((panel) => (
        <Card key={panel} className="gap-5">
          <Card.Header className="flex-row items-start justify-between gap-3">
            <div className="flex w-full min-w-0 items-start gap-3">
              <Skeleton className="size-9 shrink-0 rounded-xl" />
              <div className="w-full min-w-0 space-y-2">
                <Skeleton className="h-4 w-40 max-w-full rounded-lg" />
                <Skeleton className="h-3 w-64 max-w-full rounded-lg" />
              </div>
            </div>
            <Skeleton className="h-8 w-28 shrink-0 rounded-3xl" />
          </Card.Header>
          <Card.Content className="gap-3">
            <div className="grid gap-3 lg:grid-cols-2">
              <CardSkeleton variant="secondary" lines={3} />
              <CardSkeleton variant="secondary" lines={3} />
            </div>
          </Card.Content>
        </Card>
      ))}
    </div>
  );
}

function ColumnsSkeleton() {
  return (
    <div className="space-y-5">
      <Card className="flex-row flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-4 w-32 rounded-lg" />
          <Skeleton className="h-3.5 w-48 max-w-full rounded-lg" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-6 w-16 rounded-2xl" />
          <Skeleton className="h-6 w-20 rounded-2xl" />
        </div>
      </Card>
      <div className="grid items-start gap-5 xl:grid-cols-2">
        {[0, 1].map((column) => (
          <div key={column} className="space-y-5">
            <CardSkeleton lines={3} />
            <CardSkeleton />
          </div>
        ))}
      </div>
    </div>
  );
}

function FormSkeleton() {
  return (
    <div className="space-y-5">
      {[0, 1, 2].map((section) => (
        <Card key={section} className="gap-4">
          <Card.Header className="space-y-2">
            <Skeleton className="h-4 w-44 max-w-full rounded-lg" />
            <Skeleton className="h-3 w-80 max-w-full rounded-lg" />
          </Card.Header>
          <div className="grid gap-4 md:grid-cols-2 md:items-start">
            <FieldSkeleton />
            <FieldSkeleton />
          </div>
        </Card>
      ))}
    </div>
  );
}

function UsageSkeleton() {
  return (
    <div className="space-y-5">
      <FiltersSkeleton fields={8} toolbar />
      <div className="space-y-3">
        <StatsSkeleton count={4} />
        <StatsSkeleton count={3} />
      </div>
      <ChartsSkeleton />
    </div>
  );
}

function ChatSkeleton() {
  return (
    <div className="flex min-h-[60vh] flex-col gap-4 md:flex-row">
      <Card className="hidden w-64 shrink-0 md:flex">
        <Skeleton className="h-9 w-full rounded-3xl" />
        {[0, 1, 2, 3, 4].map((item) => (
          <Skeleton key={item} className="h-9 w-full rounded-xl" />
        ))}
      </Card>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-10 w-full rounded-xl" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
        <Card className="min-h-80 flex-1 justify-between gap-6">
          <div className="space-y-4">
            <Skeleton className="ml-auto h-10 w-1/2 rounded-2xl" />
            <Skeleton className="h-20 w-3/4 rounded-2xl" />
            <Skeleton className="ml-auto h-10 w-1/3 rounded-2xl" />
          </div>
          <Skeleton className="h-12 w-full rounded-2xl" />
        </Card>
      </div>
    </div>
  );
}

export const PAGE_SKELETONS = {
  table: TablePageSkeleton,
  rows: TableSkeleton,
  cards: CardGridSkeleton,
  panels: PanelsSkeleton,
  columns: ColumnsSkeleton,
  form: FormSkeleton,
  charts: UsageSkeleton,
  chat: ChatSkeleton,
};
