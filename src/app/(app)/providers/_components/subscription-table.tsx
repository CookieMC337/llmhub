import { useState } from "react";
import { Button, Skeleton, Table } from "@heroui/react";
import { Download, Info, LogIn, Pause, Pencil, Play, RefreshCw, RotateCcwKey, Unplug, Users } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import RowCard, { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { PlanBadge } from "@/components/console/subscription-badge";
import { columnSort, descriptorOf, sortByColumn, type ColumnSort, type SortValue } from "@/components/console/table-sort";
import RowMenu, { type RowMenuItem } from "@/components/providers/row-menu";
import { limitsFromTraffic, reportsLimits } from "@/lib/gateway/upstreams/provider-kinds";
import { useClock } from "@/lib/hooks/use-clock";
import type { LimitSnapshot, ProviderView, SignInKind, SubscriptionKeyUsage } from "@/types/providers";
import { accountMenuActions, accountRow, type AccountMenuAction, type AccountRow } from "./account-rows";
import { useSegmentName } from "./key-usage-labels";
import { accountUsage, groupSegments } from "./key-usage-view";
import LimitMeter, { ResetLine } from "./limit-meter";
import ResetSummary from "./reset-summary";
import { showsResetSummary } from "./reset-view";
import { useAccountPresentation } from "./use-account-presentation";

const ROW_KEYS = 3;

const MENU_ICONS = {
  details: Info,
  refresh: RefreshCw,
  signIn: LogIn,
  edit: Pencil,
  relink: RotateCcwKey,
  access: Users,
  pause: Pause,
  resume: Play,
  import: Download,
  disconnect: Unplug,
} as const;

function subscriptionSortValue(account: AccountRow, column: string): SortValue {
  if (column === "account") return account.title;
  if (column === "status") return account.state;
  if (column === "access") return account.assignments;
  if (column === "lastUsed") return account.lastUsed;
  if (column === "usage" && account.groups.length > 0) {
    return Math.max(...account.groups.map((group) => group.usedPercent));
  }
  return null;
}

function sortableColumn(id: string, label: string, rowHeader = false) {
  return (
    <Table.Column allowsSorting id={id} isRowHeader={rowHeader}>
      {({ sortDirection }) => <Table.SortableColumnHeader sortDirection={sortDirection}>{label}</Table.SortableColumnHeader>}
    </Table.Column>
  );
}

export type SubscriptionTableProps = {
  kind: SignInKind;
  rows: ProviderView[];
  limits: Record<string, LimitSnapshot>;
  keyUsage: SubscriptionKeyUsage | null;
  canManage: boolean;
  isBusy: (id: string) => boolean;
  onMenu: (row: ProviderView, action: AccountMenuAction) => void;
  onItem: (item: LimitSnapshot | null) => void;
};

export default function SubscriptionTable({
  label,
  kind,
  rows,
  limits,
  keyUsage,
  canManage,
  isBusy,
  onMenu,
  onItem,
}: SubscriptionTableProps & { label: string }) {
  const t = useTranslations("Subscriptions");
  const tLimits = useTranslations("Subscriptions.limits");
  const tProviders = useTranslations("Providers");
  const present = useAccountPresentation();
  const tError = useTranslations("Error");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const now = useClock(60_000);
  const [sort, setSort] = useState<ColumnSort | null>(null);
  const reports = reportsLimits(kind);
  const accounts = sortByColumn(
    rows.map((row) => ({ row, account: accountRow(row, limits[row.id], reports, now.getTime()) })),
    sort,
    ({ account }, column) => subscriptionSortValue(account, column),
  );
  const keyLabels = keyUsage?.keys ?? {};
  const segmentName = useSegmentName(keyLabels);
  const shortSegmentName = useSegmentName(keyLabels, true);
  const usageById = new Map(keyUsage?.accounts.map((item) => [item.id, item]));

  function keysFor(row: ProviderView, account: AccountRow) {
    const usage = usageById.get(row.id);
    if (!usage) return () => null;
    const view = accountUsage(account.summary.groups, usage, now.getTime());
    return (groupId: string) => {
      const segments = groupSegments(view, groupId, ROW_KEYS);
      return segments.length ? { segments, nameOf: segmentName, shortNameOf: shortSegmentName } : null;
    };
  }

  function menuLabel(action: AccountMenuAction) {
    if (action === "details") return t("menu.details");
    if (action === "refresh") return t("menu.refresh");
    if (action === "signIn") return t("menu.signIn");
    if (action === "edit") return tCommon("edit");
    if (action === "relink") return t("menu.relink");
    if (action === "access") return t("menu.access");
    if (action === "pause") return tProviders("menu.pause");
    if (action === "resume") return tProviders("menu.resume");
    if (action === "import") return tProviders("importModels");
    return tProviders("menu.disconnect");
  }

  function menu(row: ProviderView, account: AccountRow) {
    const items: RowMenuItem<AccountMenuAction>[] = accountMenuActions(canManage, row, account).map((action) => ({
      id: action,
      label: menuLabel(action),
      icon: MENU_ICONS[action],
      danger: action === "disconnect",
      disabled: action === "refresh" && account.held,
    }));
    return (
      <RowMenu
        label={t("menu.label", { name: account.title })}
        items={items}
        pending={isBusy(row.id)}
        onAction={(action) => onMenu(row, action)}
      />
    );
  }

  function recovery(account: AccountRow) {
    if (account.state !== "limited") return null;
    if (account.recovery === null) {
      return <p className="text-xs text-muted">{tLimits("resetUnknown", { reached: "false" })}</p>;
    }
    return <ResetLine at={account.recovery} reached stacked tone="warning" />;
  }

  function signIn(row: ProviderView, account: AccountRow) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-xs text-danger">{t("expiredHint")}</p>
        {canManage ? (
          <Button
            size="sm"
            variant="danger-soft"
            aria-label={t("menu.signInFor", { name: account.title })}
            onPress={() => onMenu(row, "signIn")}
          >
            <LogIn size={14} aria-hidden />
            {t("menu.signIn")}
          </Button>
        ) : null}
      </div>
    );
  }

  function usage(row: ProviderView, account: AccountRow, connectHint: string | null) {
    if (account.needsSignIn && account.summary.groups.length === 0) return signIn(row, account);
    if (connectHint && account.state === "withheld") {
      return <p className="text-xs text-warning">{connectHint}</p>;
    }
    if (!reports) return <p className="text-xs text-muted">{t("noLimits")}</p>;
    if (account.state === "checking") {
      return (
        <div className="space-y-3" aria-hidden>
          {[0, 1].map((item) => (
            <div key={item} className="space-y-2">
              <Skeleton className="h-3 w-1/2 rounded-lg" />
              <Skeleton className="h-2 w-full rounded-lg" />
            </div>
          ))}
        </div>
      );
    }
    if (account.summary.groups.length === 0) {
      if (account.failure) return <p className="text-xs text-warning">{tError("code", { code: account.failure })}</p>;
      if (account.limits) {
        const waiting = limitsFromTraffic(kind) && !account.limits.observedAt;
        return <p className="text-xs text-muted">{t(waiting ? "limits.awaitingTraffic" : "limits.none")}</p>;
      }
      return <p className="text-xs text-muted">{tCommon("none")}</p>;
    }
    const keys = keysFor(row, account);
    return (
      <div className="space-y-3">
        {account.needsSignIn ? signIn(row, account) : null}
        {account.summary.groups.map((group) => (
          <LimitMeter key={group.id} account={account} group={group} compact keys={keys(group.id)} />
        ))}
        {showsResetSummary(account.limits?.resetCredits) ? (
          <ResetSummary row={row} credits={account.limits.resetCredits} canManage={canManage} onItem={onItem} />
        ) : null}
        {account.detailed ? (
          <Button
            size="sm"
            variant="ghost"
            aria-label={t("limits.allLimitsFor", { count: account.groups.length, name: account.title })}
            onPress={() => onMenu(row, "details")}
          >
            {t("limits.allLimits", { count: account.groups.length })}
          </Button>
        ) : null}
      </div>
    );
  }

  function access(account: AccountRow) {
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-sm whitespace-nowrap text-foreground">
        <Users size={14} aria-hidden className={account.restricted ? "shrink-0 text-warning" : "shrink-0 text-muted"} />
        {t("access.short", { restricted: String(account.restricted), count: account.assignments })}
      </span>
    );
  }

  function lastUsed(account: AccountRow) {
    return (
      <span className="text-sm whitespace-nowrap text-foreground">
        {account.lastUsed === null ? t("neverUsed") : format.relativeTime(new Date(account.lastUsed), now)}
      </span>
    );
  }

  const items = accounts.map(({ row, account }) => {
    const { status, badges, connectHint, subtitle } = present(account);
    return {
      id: row.id,
      title: account.title,
      subtitle,
      chips: (
        <>
          <PlanBadge plan={account.plan} />
          {badges}
        </>
      ),
      status,
      recovery: recovery(account),
      usage: usage(row, account, connectHint),
      access: access(account),
      lastUsed: lastUsed(account),
      menu: menu(row, account),
    };
  });

  return (
    <>
      <RowCards label={label}>
        {items.map((item) => (
          <RowCard
            key={item.id}
            title={item.title}
            description={item.subtitle}
            aside={item.menu}
            chips={
              <>
                {item.status}
                {item.chips}
              </>
            }
            details={[
              { label: t("columns.usage"), value: item.usage, wide: true },
              ...(item.recovery ? [{ label: tCommon("status"), value: item.recovery, wide: true }] : []),
              { label: t("columns.access"), value: item.access },
              { label: t("columns.lastUsed"), value: item.lastUsed },
            ]}
          />
        ))}
      </RowCards>
      <Table aria-label={label} className={TABLE_FROM_LG}>
        <Table.ScrollContainer>
          <Table.Content
            aria-label={label}
            className="min-w-[62rem]"
            sortDescriptor={sort ? descriptorOf(sort) : undefined}
            onSortChange={(descriptor) => setSort(columnSort(descriptor, sort))}
          >
            <Table.Header>
              {sortableColumn("account", t("columns.account"), true)}
              {sortableColumn("status", tCommon("status"))}
              {sortableColumn("usage", t("columns.usage"))}
              {sortableColumn("access", t("columns.access"))}
              {sortableColumn("lastUsed", t("columns.lastUsed"))}
              <Table.Column>{tCommon("actions")}</Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((item) => (
                <Table.Row key={item.id} id={item.id}>
                  <Table.Cell>
                    <div className="min-w-0 space-y-1">
                      <div>
                        <p className="text-sm font-medium break-words">{item.title}</p>
                        <p className="text-xs break-words text-muted">{item.subtitle}</p>
                      </div>
                      <div className="flex flex-wrap gap-1">{item.chips}</div>
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="min-w-36 space-y-1">
                      <div className="flex flex-wrap gap-1">{item.status}</div>
                      {item.recovery}
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="min-w-72">{item.usage}</div>
                  </Table.Cell>
                  <Table.Cell>{item.access}</Table.Cell>
                  <Table.Cell>{item.lastUsed}</Table.Cell>
                  <Table.Cell>{item.menu}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </>
  );
}
