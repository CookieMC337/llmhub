import type { ReactElement } from "react";

type OverviewGridProps = {
  stats: ReactElement | null;
  activity: ReactElement | null;
  outcomes: ReactElement | null;
  attention: ReactElement;
};

export default function OverviewGrid({ stats, activity, outcomes, attention }: OverviewGridProps) {
  if (!activity) {
    return (
      <div className={stats ? "grid gap-5 lg:grid-cols-2" : undefined}>
        {stats}
        {attention}
      </div>
    );
  }

  return (
    <>
      {stats}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {activity}
        <div className={outcomes ? "grid min-w-0 gap-5 lg:grid-cols-2 xl:grid-cols-1" : "grid min-w-0"}>
          {outcomes}
          {attention}
        </div>
      </div>
    </>
  );
}
