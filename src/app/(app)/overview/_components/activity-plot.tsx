import { useId } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartTooltip from "@/components/console/chart-tooltip";
import type { OverviewDay, OverviewTotals } from "@/types/console";

type ActivityMetric = Exclude<keyof OverviewTotals, "errors">;

const TICK = { fill: "var(--muted)", fontSize: 12 };
const DOT = { fill: "var(--accent)", stroke: "var(--surface)", strokeWidth: 2 };

export default function ActivityPlot({ daily, metric }: { daily: OverviewDay[]; metric: ActivityMetric }) {
  const format = useFormatter();
  const t = useTranslations("Overview.activity");
  const label = t(`metrics.${metric}`);
  const fillId = useId();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={daily} aria-label={t("chart", { metric: label })} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.34} />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke="var(--separator)" strokeDasharray="3 4" vertical={false} />
        <XAxis
          dataKey="day"
          tick={TICK}
          tickLine={false}
          axisLine={false}
          tickMargin={10}
          tickFormatter={(day) => format.dateTime(Date.parse(day), { weekday: "short", timeZone: "UTC" })}
        />
        <YAxis
          tick={TICK}
          tickLine={false}
          axisLine={false}
          width="auto"
          tickCount={5}
          allowDecimals={metric === "spend"}
          tickFormatter={(value) => format.number(value, "axis")}
        />
        <Tooltip
          isAnimationActive={false}
          cursor={{ stroke: "var(--accent)", strokeOpacity: 0.4, strokeDasharray: "4 4" }}
          content={({ active, payload, label }) => (
            <div role="status">
              <ChartTooltip
                active={active}
                payload={payload}
                labelText={typeof label === "string" ? format.dateTime(Date.parse(label), "utcDate") : undefined}
                formatValue={(_, value) => format.number(value, metric === "spend" ? "money" : "integer")}
              />
            </div>
          )}
        />
        <Area
          type="monotone"
          dataKey={metric}
          name={label}
          stroke="var(--accent)"
          strokeWidth={2.5}
          fill={`url(#${fillId})`}
          dot={{ ...DOT, r: 4 }}
          activeDot={{ ...DOT, r: 6 }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
