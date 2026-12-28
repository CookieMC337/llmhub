import AnimatedNumber from "@/components/console/animated-number";
import type { NumberFormatName } from "@/i18n/formats";

export default function UsageMetrics({ items }: { items: { label: string; value: number; format?: NumberFormatName }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-4 md:grid-cols-4">
      {items.map(({ label, value, format }) => (
        <div key={label}>
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="text-xl font-semibold tracking-tight">
            <AnimatedNumber value={value} format={format} fromZero />
          </dd>
        </div>
      ))}
    </dl>
  );
}
