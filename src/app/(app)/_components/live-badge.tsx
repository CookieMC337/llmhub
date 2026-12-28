"use client";

import { useState } from "react";
import { Button, Popover, Separator } from "@heroui/react";
import { useFormatter, useTranslations } from "next-intl";
import { usePathname } from "@/i18n/routing";
import { useClock } from "@/lib/hooks/use-clock";
import type { ServerHealth } from "@/types/updates";
import { useBuildStatus } from "./build-status";
import { useConsoleScope } from "./console-scope";
import { ProjectCredits, VersionLink } from "./project-credits";
import { phasePercent, updaterActive } from "./updater-history-view";
import UpdaterPanel, { Fact } from "./updater-panel";

const DOT_COLORS: Record<ServerHealth, string> = {
  live: "bg-success",
  updating: "bg-warning",
  restarting: "bg-warning",
  reconnecting: "bg-warning",
  down: "bg-danger",
  connecting: "bg-accent",
};

export default function LiveBadge() {
  const t = useTranslations("Common");
  const format = useFormatter();
  const now = useClock(30_000);
  const build = useBuildStatus();
  const { kind } = useConsoleScope();
  const pathname = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const health = build?.health ?? "connecting";
  const label = t("health.status", { status: health });
  const live = build?.live ?? null;
  const served = build?.served ?? null;
  const pulsing = health === "live" || health === "updating" || health === "restarting";
  const run = health === "updating" && live?.updater && updaterActive(live.updater) ? live.updater : null;
  const percent = run ? phasePercent(run) : null;
  const shown = run ? t("live.phase", { state: run.state, known: String(percent !== null), percent: (percent ?? 0) / 100 }) : label;

  return (
    <>
      <span className="sr-only" role="status">
        {label}
      </span>
      <Popover isOpen={openPath === pathname} onOpenChange={(open) => setOpenPath(open ? pathname : null)}>
        <Button size="sm" variant="ghost" aria-label={t("live.open", { status: label })} className="min-w-0">
          <span className="relative flex size-2 shrink-0" aria-hidden>
            {pulsing ? (
              <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 motion-safe:animate-ping ${DOT_COLORS[health]}`} />
            ) : null}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${DOT_COLORS[health]}`} />
          </span>
          <span className={health === "down" ? "truncate text-danger" : "hidden truncate tabular-nums sm:inline"}>{shown}</span>
        </Button>
        <Popover.Content placement="bottom start" className="w-80 max-w-[calc(100vw-2rem)]">
          <Popover.Dialog className="space-y-3">
            <Popover.Heading className="text-sm font-semibold text-foreground">{t("live.title")}</Popover.Heading>
            <ul className="divide-y divide-border">
              <Fact label={t("live.connection")}>{label}</Fact>
              <Fact label={t("live.version")}>
                <VersionLink version={served?.version ?? build?.loaded ?? ""} />
              </Fact>
              {served ? <Fact label={t("live.started")}>{format.relativeTime(new Date(served.startedAt), now)}</Fact> : null}
            </ul>
            {health === "restarting" || health === "updating" ? <p className="text-xs text-muted">{t("live.draining")}</p> : null}
            {live?.canRead && build ? (
              <>
                <Separator />
                <UpdaterPanel
                  updater={live.updater}
                  canManage={live.canManage}
                  onView={build.setUpdater}
                  onOpenDetails={kind === "platform" ? () => setOpenPath(null) : undefined}
                />
              </>
            ) : null}
            <Separator />
            <ProjectCredits />
          </Popover.Dialog>
        </Popover.Content>
      </Popover>
    </>
  );
}
