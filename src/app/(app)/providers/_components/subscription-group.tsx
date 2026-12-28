"use client";

import { Button, Chip, Skeleton } from "@heroui/react";
import { Link2, Plus, SlidersHorizontal, Sunrise, TimerReset } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { kindIcon } from "@/components/providers/kind-icons";
import RowMenu, { type RowMenuItem } from "@/components/providers/row-menu";
import type { AccountStrategy } from "@/types/providers";
import type { AutoResetPolicy } from "@/types/resets";
import { STRATEGY_ICONS } from "./account-routing-picker";
import { ACCOUNT_STATE_COLOR, type CountedState } from "./account-status";
import SubscriptionTable, { type SubscriptionTableProps } from "./subscription-table";

type GroupAction = "settings" | "link";

type SubscriptionGroupProps = SubscriptionTableProps & {
  total: number;
  counts: { state: CountedState; count: number }[];
  settingsLoaded: boolean;
  strategy: AccountStrategy;
  autoReset: AutoResetPolicy | null;
  kickoff: string | null;
  onAdd: () => void;
  onSettings: () => void;
  onCreateLink: () => void;
};

export default function SubscriptionGroup({
  total,
  counts,
  settingsLoaded,
  strategy,
  autoReset,
  kickoff,
  onAdd,
  onSettings,
  onCreateLink,
  ...table
}: SubscriptionGroupProps) {
  const { kind, canManage } = table;
  const t = useTranslations("Subscriptions");
  const tRouting = useTranslations("Subscriptions.routing");
  const tProviders = useTranslations("Providers");
  const format = useFormatter();
  const name = tProviders("kindShort", { kind });
  const StrategyIcon = STRATEGY_ICONS[strategy];
  const titleId = `subscriptions-${kind}`;
  const groupItems: RowMenuItem<GroupAction>[] = canManage
    ? [
        {
          id: "settings",
          label: t("group.settings", { features: autoReset !== null ? "resets" : kickoff !== null ? "kickoff" : "routing" }),
          icon: SlidersHorizontal,
        },
        { id: "link", label: t("group.createLink", { provider: name }), icon: Link2 },
      ]
    : [];

  return (
    <section aria-labelledby={titleId} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-72 items-start gap-3">
          <IconTile icon={kindIcon(kind)} />
          <div className="min-w-0 flex-1 space-y-2">
            <h2 id={titleId} className="text-base font-semibold break-words text-foreground">
              {t.rich("group.title", {
                provider: name,
                channel: tProviders("channel", { kind }),
                count: total,
                muted: (chunks) => <span className="font-normal text-muted">{chunks}</span>,
              })}
            </h2>
            <div className="flex flex-wrap items-center gap-1">
              {counts.map(({ state, count }) => (
                <Chip key={state} size="sm" variant="soft" color={ACCOUNT_STATE_COLOR[state]} className="whitespace-nowrap">
                  {t("stateCount", { state, count })}
                </Chip>
              ))}
              {settingsLoaded ? (
                <>
                  <Chip size="sm" variant="soft" className="whitespace-nowrap">
                    <StrategyIcon size={12} aria-hidden />
                    {t("settings.routingSummary", { method: tRouting("method", { strategy }) })}
                  </Chip>
                  {autoReset ? (
                    <Chip size="sm" variant="soft" color={autoReset.enabled ? "success" : "default"} className="whitespace-nowrap">
                      <TimerReset size={12} aria-hidden />
                      {t("settings.autoResetSummary", {
                        enabled: String(autoReset.enabled),
                        percent: format.number(autoReset.percent / 100, { style: "percent" }),
                      })}
                    </Chip>
                  ) : null}
                  {kickoff !== null ? (
                    <Chip size="sm" variant="soft" color={kickoff ? "success" : "default"} className="whitespace-nowrap">
                      <Sunrise size={12} aria-hidden />
                      {t("settings.kickoffSummary", { enabled: String(kickoff !== ""), model: kickoff })}
                    </Chip>
                  ) : null}
                </>
              ) : (
                <Skeleton className="h-5 w-40 rounded-2xl" />
              )}
            </div>
          </div>
        </div>
        {canManage ? (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              aria-label={tProviders("formTitle", { mode: "connect", name: tProviders("kindName", { kind }) })}
              onPress={onAdd}
            >
              <Plus size={14} aria-hidden />
              {t("addAccount")}
            </Button>
            <RowMenu
              label={t("group.menu", { provider: name })}
              items={groupItems}
              onAction={(action) => {
                if (action === "settings") onSettings();
                if (action === "link") onCreateLink();
              }}
            />
          </div>
        ) : null}
      </div>

      <SubscriptionTable {...table} label={t("group.label", { provider: name })} />
    </section>
  );
}
