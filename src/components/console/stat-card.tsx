import { Card, Skeleton } from "@heroui/react";
import type { LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import AnimatedNumber from "@/components/console/animated-number";
import IconTile from "@/components/console/icon-tile";
import type { NumberFormatName } from "@/i18n/formats";
import type { Tone } from "@/types/console";

type StatCardProps = {
  format?: NumberFormatName;
  icon?: LucideIcon;
  tone?: Tone;
  hint?: string | null;
  animateOnMount?: boolean;
} & ({ label: string; value: string | number | null; pending?: boolean } | { label?: never; value?: never; pending: true });

export default function StatCard({
  label,
  value,
  format = "integer",
  icon,
  tone = "accent",
  hint,
  pending = false,
  animateOnMount = true,
}: StatCardProps) {
  const t = useTranslations("Common");
  const loading = pending || value === null;
  return (
    <Card className="@container gap-1.5" aria-busy={loading || undefined}>
      <div className="flex min-h-7 items-center justify-between gap-3">
        {label === undefined ? (
          <>
            <Skeleton className="h-3.5 w-24 max-w-full rounded-lg" />
            <Skeleton className="size-7 shrink-0 rounded-xl" />
          </>
        ) : (
          <>
            <Card.Description className="min-w-0">{label}</Card.Description>
            {icon ? <IconTile icon={icon} tone={loading ? "neutral" : tone} size="sm" /> : null}
          </>
        )}
      </div>
      {loading ? (
        <>
          <Skeleton className="my-1 h-6 w-20 rounded-lg" />
          {label !== undefined ? <span className="sr-only">{t("notLoaded")}</span> : null}
        </>
      ) : (
        <p className="text-xl font-semibold tracking-tight tabular-nums wrap-anywhere text-foreground @min-[13rem]:text-2xl">
          {typeof value === "number" ? <AnimatedNumber value={value} format={format} fromZero={animateOnMount} /> : value}
        </p>
      )}
      {hint && !loading ? <p className="text-xs text-muted">{hint}</p> : null}
      {hint === null && loading ? <Skeleton className="my-0.5 h-3 w-2/3 rounded-lg" /> : null}
    </Card>
  );
}
