import type { ReactNode } from "react";
import { Button, Chip, Spinner } from "@heroui/react";
import { Gauge, Pause, Play, ShieldCheck, Wallet } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import RowCard, { type RowDetail } from "@/components/console/row-cards";
import { PlanBadge } from "@/components/console/subscription-badge";
import { kindIcon } from "@/components/providers/kind-icons";
import { useClock } from "@/lib/hooks/use-clock";
import type { ConnectLinkView, ConnectShareView, ConnectUsage } from "@/types/connect";
import ConnectPrivacyChips from "./connect-privacy-chips";
import {
  ACCOUNT_POOLS,
  ACCOUNT_STATUS_COLOR,
  LINK_STATE_COLOR,
  linkState,
  reservePercent,
  reserves,
  SHARE_STATE_COLOR,
  shareState,
} from "./connect-view";
import ShareBudgetMeter from "./share-budget-meter";

type MirrorControls = {
  disabled: boolean;
  isPending: (id: string) => boolean;
  onToggle: (id: string, enabled: boolean) => void;
};

type CardProps = {
  usageDays: number;
  menu: ReactNode;
} & ({ connection: ConnectLinkView; mirrors?: MirrorControls } | { connection: ConnectShareView; mirrors?: never });

export default function ConnectCard({ connection, usageDays, menu, mirrors }: CardProps) {
  const t = useTranslations("HubConnect");
  const tProviders = useTranslations("Providers");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const now = useClock(60_000);
  const isShare = "settings" in connection;
  const side = isShare ? "shares" : "links";
  const { label, accounts, usageCeiling } = connection;
  const noLogging = isShare ? connection.peerNoLogging : connection.requireNoLogging;
  const noPii = isShare ? connection.peerNoPii : connection.requireNoPii;

  const usageText = (usage: ConnectUsage) =>
    t("usage", {
      requests: usage.requests,
      tokens: format.number(usage.tokens, { notation: "compact", maximumFractionDigits: 1 }),
      cost: format.number(usage.cost, "money"),
    });

  const seen = (at: string | null) => (at ? format.relativeTime(new Date(at), Math.max(now.getTime(), Date.parse(at))) : t("never"));

  function accountDetails(): RowDetail[] {
    if (!accounts.length) {
      return [{ label: t("columns.accounts"), value: <span className="text-muted">{t(`${side}.noAccounts`)}</span>, wide: true }];
    }
    return ACCOUNT_POOLS.flatMap((pool) => {
      const pooled = accounts.filter((account) => account.pool === pool);
      if (!pooled.length) return [];
      const list = (
        <ul aria-label={t(`${side}.accountsOf`, { label, pool })} className="space-y-2">
          {pooled.map((account) => {
            const { providerId, kind, plan } = account;
            const Icon = kindIcon(kind);
            const name = account.account || tProviders(pool === "api" ? "kindName" : "kindShort", { kind });
            const enabled = !("enabled" in account) || account.enabled;
            const status = !enabled && account.status === "active" ? "paused" : account.status;
            const ToggleIcon = enabled ? Pause : Play;
            return (
              <li key={providerId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="flex min-w-0 flex-1 basis-56 items-center gap-2">
                  <Icon size={14} aria-hidden className="shrink-0 text-muted" />
                  <span className="min-w-0 break-words">{name}</span>
                  <PlanBadge plan={plan} />
                  {status !== "active" ? (
                    <Chip size="sm" variant="soft" color={ACCOUNT_STATUS_COLOR[status]} className="whitespace-nowrap">
                      {t("accountStatus", { status })}
                    </Chip>
                  ) : null}
                </span>
                <span className="text-xs whitespace-nowrap text-muted tabular-nums">{usageText(account.usage)}</span>
                {mirrors && pool === "api" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    isIconOnly
                    isDisabled={mirrors.disabled}
                    isPending={mirrors.isPending(providerId)}
                    aria-label={t("links.mirrorToggle", { enabled: String(enabled), name })}
                    onPress={() => mirrors.onToggle(providerId, !enabled)}
                  >
                    {({ isPending }) => (isPending ? <Spinner color="current" size="sm" /> : <ToggleIcon size={14} aria-hidden />)}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      );
      return [{ label: t("columns.pool", { pool }), value: list, wide: true }];
    });
  }

  function linkDetails(link: ConnectLinkView) {
    const state = linkState(link);
    const details: RowDetail[] = [];
    if (state !== "active") {
      const hint =
        state === "held"
          ? t("links.heldHint", { reason: link.holdReason, logging: link.logging, pii: link.pii })
          : t("links.stateHint", { state });
      details.push({ label: tCommon("status"), value: <span className="text-warning">{hint}</span>, wide: true });
    }
    details.push(
      { label: t("columns.logging"), value: t("links.loggingHint", { logging: link.logging }), wide: true },
      { label: t("columns.pii"), value: t("links.piiHint", { pii: link.pii }), wide: true },
    );
    return {
      description: t("links.host", { host: link.host, versioned: String(Boolean(link.hostVersion)), version: link.hostVersion }),
      state: state === "held" ? t("links.heldState", { reason: link.holdReason }) : t("links.state", { state }),
      color: LINK_STATE_COLOR[state],
      details,
      activity: { label: t("columns.synced"), value: seen(link.syncedAt) },
    };
  }

  function shareDetails(share: ConnectShareView) {
    const state = shareState(share);
    const details: RowDetail[] = [];
    if (share.refusedAt) {
      details.push({
        label: t("shares.refusedLabel"),
        value: (
          <span className="text-warning">
            {t("shares.refused", {
              named: String(Boolean(share.refusedPeer)),
              name: share.refusedPeer,
              date: format.dateTime(new Date(share.refusedAt), { dateStyle: "medium", timeStyle: "short" }),
            })}
          </span>
        ),
        wide: true,
      });
    }
    if (share.settings.allowApi && share.budgetUsage) {
      details.push({
        label: t("columns.budget"),
        value: <ShareBudgetMeter usage={share.budgetUsage} period={share.settings.budgetPeriod} label={label} />,
        wide: true,
      });
    }
    details.push(
      {
        label: t("columns.logging"),
        value: (
          <span className={share.logsContent && noLogging ? "text-warning" : undefined}>
            {t("shares.loggingHint", { logged: String(share.logsContent), peer: String(noLogging) })}
          </span>
        ),
        wide: true,
      },
      {
        label: t("columns.pii"),
        value: (
          <span className={share.inspectsPii && noPii ? "text-warning" : undefined}>
            {t("shares.piiHint", { inspected: String(share.inspectsPii), peer: String(noPii) })}
          </span>
        ),
        wide: true,
      },
    );
    return {
      description: t("shares.createdBy", {
        named: String(Boolean(share.createdBy)),
        name: share.createdBy,
        date: format.dateTime(new Date(share.createdAt), { dateStyle: "medium" }),
      }),
      state: t("shares.state", { state }),
      color: SHARE_STATE_COLOR[state],
      details,
      activity: {
        label: t("columns.peer"),
        value: share.lastSeenAt
          ? t("shares.peer", { named: String(Boolean(share.peerName)), name: share.peerName, seen: seen(share.lastSeenAt) })
          : t("shares.peerWaiting"),
      },
    };
  }

  function shareLimitChips({ settings, budgetUsage }: ConnectShareView) {
    if (!settings.allowApi) return null;
    return (
      <>
        <Chip size="sm" variant="soft" color="warning" className="whitespace-nowrap">
          {t("shares.apiShared")}
        </Chip>
        {budgetUsage ? null : (
          <Chip size="sm" variant="soft" className="whitespace-nowrap tabular-nums">
            <Wallet size={12} aria-hidden />
            {t("shares.budgetChip", {
              capped: String(settings.budget > 0),
              amount: format.number(settings.budget, "money"),
              period: settings.budgetPeriod,
            })}
          </Chip>
        )}
        {settings.rpm > 0 ? (
          <Chip size="sm" variant="soft" className="whitespace-nowrap tabular-nums">
            <Gauge size={12} aria-hidden />
            {t("shares.rpmChip", { rpm: settings.rpm })}
          </Chip>
        ) : null}
      </>
    );
  }

  const card = isShare ? shareDetails(connection) : linkDetails(connection);
  return (
    <RowCard
      title={label}
      description={card.description}
      aside={
        <>
          <Chip size="sm" variant="soft" color={card.color} className="whitespace-nowrap">
            {card.state}
          </Chip>
          {menu}
        </>
      }
      chips={
        <>
          <ConnectPrivacyChips
            logging={isShare ? (connection.logsContent ? "on" : "off") : connection.logging}
            pii={isShare ? (connection.inspectsPii ? "on" : "off") : connection.pii}
          />
          {noLogging ? (
            <Chip size="sm" variant="soft" className="whitespace-nowrap">
              <ShieldCheck size={12} aria-hidden />
              {t(isShare ? "shares.peerNoLogging" : "links.noLoggingOnly")}
            </Chip>
          ) : null}
          {noPii ? (
            <Chip size="sm" variant="soft" className="whitespace-nowrap">
              <ShieldCheck size={12} aria-hidden />
              {t(isShare ? "shares.peerNoPii" : "links.noPiiOnly")}
            </Chip>
          ) : null}
          {reserves(usageCeiling) ? (
            <Chip size="sm" variant="soft" className="whitespace-nowrap">
              {t(`${side}.reserve`, { percent: format.number((isShare ? reservePercent(usageCeiling) : usageCeiling) / 100, "percent") })}
            </Chip>
          ) : null}
          {isShare ? shareLimitChips(connection) : null}
        </>
      }
      details={[
        ...card.details,
        ...accountDetails(),
        { label: t("columns.usage", { days: usageDays }), value: usageText(connection.usage) },
        card.activity,
      ]}
    />
  );
}
