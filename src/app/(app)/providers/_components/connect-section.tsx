import type { ReactNode } from "react";
import { Cable, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";

export default function ConnectSection({
  side,
  emptyHint,
  actions,
  children,
}: {
  side: "links" | "shares";
  emptyHint: string;
  actions?: ReactNode;
  children: ReactNode[];
}) {
  const t = useTranslations("HubConnect");
  const id = `connect-${side}`;
  const title = t(`${side}.title`);
  const empty = children.length === 0;
  return (
    <section aria-labelledby={id} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <h2 id={id} className="text-base font-semibold text-foreground">
            {title}
          </h2>
          <p className="text-sm text-muted">{t(`${side}.description`)}</p>
        </div>
        {empty ? null : actions}
      </div>
      {empty ? (
        <EmptyState icon={side === "links" ? Cable : Share2} title={t(`${side}.empty`)} description={emptyHint} action={actions} />
      ) : (
        <ul aria-label={title} className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          {children}
        </ul>
      )}
    </section>
  );
}
