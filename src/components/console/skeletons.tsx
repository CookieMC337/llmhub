import { Card, Skeleton } from "@heroui/react";
import StatCard from "./stat-card";

const STAT_GRIDS = {
  3: "grid gap-3 sm:grid-cols-3",
  4: "grid grid-cols-2 gap-3 lg:grid-cols-4",
} as const;

export type StatCount = keyof typeof STAT_GRIDS;

export function HeaderSkeleton() {
  return (
    <div className="mb-6 flex items-start gap-3">
      <Skeleton className="mt-0.5 size-8 shrink-0 rounded-2xl" />
      <div className="min-w-0 flex-1 space-y-2 pt-1">
        <Skeleton className="h-5 w-48 max-w-full rounded-lg" />
        <Skeleton className="h-3.5 w-80 max-w-full rounded-lg" />
      </div>
    </div>
  );
}

const TAB_WIDTHS = ["w-24", "w-20", "w-28"] as const;

export function TabsSkeleton() {
  return (
    <div className="flex h-8.25 items-center gap-8 border-b border-border px-4">
      {TAB_WIDTHS.map((width) => (
        <Skeleton key={width} className={`h-3.5 rounded-lg ${width}`} />
      ))}
    </div>
  );
}

export function StatsSkeleton({ count }: { count: StatCount }) {
  return (
    <div className={STAT_GRIDS[count]}>
      {Array.from({ length: count }, (_, item) => (
        <StatCard key={item} pending />
      ))}
    </div>
  );
}

export function CardSkeleton({ variant = "default", lines = 2 }: { variant?: "default" | "secondary"; lines?: number }) {
  return (
    <Card variant={variant}>
      <Card.Header className="flex-row items-start gap-3">
        <Skeleton className="size-9 shrink-0 rounded-xl" />
        <div className="w-full min-w-0 space-y-2">
          <Skeleton className="h-4 w-2/5 rounded-lg" />
          <Skeleton className="h-3 w-3/5 rounded-lg" />
        </div>
      </Card.Header>
      <Card.Content>
        <div className="w-full space-y-2">
          {Array.from({ length: lines }, (_, line) => (
            <Skeleton key={line} className={`h-3 rounded-lg ${line === lines - 1 ? "w-3/5" : "w-full"}`} />
          ))}
        </div>
      </Card.Content>
      <Card.Footer className="gap-2">
        <Skeleton className="h-8 w-24 rounded-3xl" />
        <Skeleton className="size-8 rounded-3xl" />
      </Card.Footer>
    </Card>
  );
}

export function FieldSkeleton({ filter = false }: { filter?: boolean }) {
  return (
    <div className="space-y-2">
      <Skeleton className={filter ? "h-3.5 w-20 rounded-lg" : "h-3.5 w-28 rounded-lg"} />
      <Skeleton className="h-10 w-full rounded-xl" />
      {filter ? null : <Skeleton className="h-3 w-3/5 rounded-lg" />}
    </div>
  );
}

export function FiltersSkeleton({ fields, toolbar = false }: { fields: number; toolbar?: boolean }) {
  return (
    <div className="flex flex-col gap-5">
      {toolbar ? (
        <div className="flex flex-wrap justify-end gap-2">
          <Skeleton className="h-10 w-32 rounded-3xl" />
          <Skeleton className="h-10 w-36 rounded-3xl" />
        </div>
      ) : null}
      <div className={`${toolbar ? "grid" : "hidden md:grid"} gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`}>
        {Array.from({ length: fields }, (_, field) => (
          <div key={field} className={toolbar && field > 0 ? "hidden md:block" : undefined}>
            <FieldSkeleton filter />
          </div>
        ))}
      </div>
      {toolbar ? null : (
        <div className="hidden flex-wrap items-center gap-3 md:flex">
          <Skeleton className="h-6 w-40 rounded-3xl" />
          <Skeleton className="h-10 w-24 rounded-3xl" />
          <Skeleton className="h-10 w-20 rounded-3xl" />
        </div>
      )}
      <Card className="md:hidden">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-4 w-28 rounded-lg" />
          <Skeleton className="size-4 rounded-md" />
        </div>
      </Card>
    </div>
  );
}
