import { Pie, PieChart } from "recharts";

export default function OutcomeRing({ outcomes }: { outcomes: { name: string; value: number; fill: string }[] }) {
  return (
    <PieChart width={108} height={108} accessibilityLayer={false}>
      <Pie
        data={outcomes}
        dataKey="value"
        innerRadius={39}
        outerRadius={49}
        startAngle={90}
        endAngle={-270}
        stroke="var(--surface)"
        strokeWidth={2}
        isAnimationActive={false}
      />
    </PieChart>
  );
}
