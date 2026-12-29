"use client";

import { useState, useTransition } from "react";
import { Button, Chip, SearchField, Table, toast, useOverlayState } from "@heroui/react";
import { BookOpen, Network, Pencil, Plus, Power, PowerOff, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import ConfirmDialog from "@/components/console/confirm-dialog";
import SubscriptionBadge, { InternalBadge } from "@/components/console/subscription-badge";
import EmptyState from "@/components/console/empty-state";
import PageStatus from "@/components/console/page-status";
import RowCard, { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { columnSort, descriptorOf, sortByColumn, type ColumnSort } from "@/components/console/table-sort";
import { useErrorToast } from "@/components/console/use-error-toast";
import SearchSelect from "@/components/console/search-select";
import RowMenu, { type RowMenuItem } from "@/components/providers/row-menu";
import {
  deleteModelGroupAction,
  deleteModelGroupsAction,
  loadModelsAction,
  setModelGroupEnabledAction,
  setModelGroupsEnabledAction,
} from "../_action";
import { useActionData } from "@/lib/hooks/use-action-data";
import { setSearchParams, useSearchParam } from "@/lib/hooks/use-search-param";
import { isActionFail } from "@/lib/http/action-result";
import { splitTag } from "@/lib/gateway/catalog/model-catalog";
import type { ModelGroupView, ProviderOpt } from "@/types/models";
import { hiddenFrom, routePool } from "@/lib/gateway/routing/route-pool";
import { modelRole } from "@/lib/models/model-role";
import CapabilityBadges from "./capability-badges";
import { routedCapabilities } from "./capability-view";
import BulkBar from "./bulk-bar";
import { contextRange, contextWindowOf } from "./deployment-draft";
import { groupMatches } from "./group-summary";
import ModelGroupDialog from "./model-group-dialog";
import { afterBulk, type BulkAction, type BulkRow } from "./model-selection";
import { ALL_ROUTES, groupRouting, matchesRoute, ROUTE_FILTERS, routedProviders } from "./route-filter";
import SelectBox from "./select-box";
import { useGroupSummary } from "./use-group-summary";
import { useModelSelection } from "./use-model-selection";

const SEARCH_FROM = 6;

type GroupAction = "edit" | "toggle" | "delete";

export default function GroupsTab() {
  const t = useTranslations("Models");
  const tCatalog = useTranslations("ModelCatalog");
  const tBulk = useTranslations("ModelBulk");
  const tCommon = useTranslations("Common");
  const showError = useErrorToast();
  const format = useFormatter();
  const [editing, setEditing] = useState<ModelGroupView | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ModelGroupView | null>(null);
  const [, startChange] = useTransition();
  const groupParam = useSearchParam("group");
  const [typed, setTyped] = useState<string | null>(null);
  const [sort, setSort] = useState<ColumnSort | null>(null);
  const [routeFilter, setRouteFilter] = useState<string>(ALL_ROUTES);
  const query = typed ?? groupParam ?? "";
  const formState = useOverlayState();
  const removeState = useOverlayState();
  const page = useActionData<{
    groups: ModelGroupView[];
    providers: ProviderOpt[];
    canManage: boolean;
    canManageProviders: boolean;
  }>(loadModelsAction);
  const { data, setData } = page;
  const summarize = useGroupSummary(data?.providers ?? []);

  function setGroups(update: (current: ModelGroupView[]) => ModelGroupView[]) {
    setData((current) => ({ ...current, groups: update(current.groups) }));
  }

  const groups = data?.groups ?? [];
  const providers = data?.providers ?? [];
  const routeOptions = [
    ...ROUTE_FILTERS.map((option) => ({ id: option, label: tBulk("filter.option", { filter: option }) })),
    ...routedProviders(groups, providers),
  ];
  const shownRoute = routeOptions.some((option) => option.id === routeFilter) ? routeFilter : ALL_ROUTES;
  const rows = groups.map((group) => ({
    group,
    bulk: { alias: group.alias, state: group.enabled ? "active" : "disabled", routing: groupRouting(group, providers) } satisfies BulkRow,
    text: summarize({
      deployments: group.deployments,
      strategy: group.strategy,
      fallbackGroups: group.fallbackGroups,
      overflowGroup: group.overflowGroup,
      billingMode: group.billingMode,
      priceInput: group.priceInput,
      priceOutput: group.priceOutput,
      priceWindows: group.priceWindows.length,
    }),
  }));
  const searchable = groups.length >= SEARCH_FROM || Boolean(groupParam);
  const matched = rows.filter(
    (row) => matchesRoute(row.group, row.bulk.routing, shownRoute) && groupMatches(row.group, row.text.summary.targets, searchable ? query : ""),
  );
  const shown = sortByColumn(matched, sort, (row, column) => {
    if (column === "alias") return row.group.alias;
    if (column === "routing") return row.text.summary.endpoints;
    if (column === "enabled") return row.group.enabled;
    if (column === "context") {
      const range = contextRange(row.group.deployments.map((dep) => contextWindowOf(providers, dep.providerId, dep.model)));
      return range.range === "none" ? null : range.max;
    }
    return null;
  });
  const visible = shown.map((row) => row.bulk);
  const selection = useModelSelection(
    visible,
    rows.map((row) => row.bulk),
  );

  if (!data) {
    return <PageStatus state={page} />;
  }

  const { canManage, canManageProviders } = data;

  async function runBulk(action: BulkAction, aliases: string[]) {
    const result =
      action === "delete"
        ? await deleteModelGroupsAction({ aliases })
        : await setModelGroupsEnabledAction({ aliases, enabled: action === "enable" });
    if (!isActionFail(result)) setGroups((current) => afterBulk(current, action, result));
    return result;
  }

  function rowBox(group: ModelGroupView) {
    return (
      <SelectBox
        mark={selection.markOf([group.alias])}
        label={tBulk("select.one", { alias: group.alias })}
        onChange={(on) => selection.set([group.alias], on)}
      />
    );
  }

  function search(value: string) {
    setTyped(value);
    if (groupParam) setSearchParams({ group: null });
  }

  function pooledRoutes(group: ModelGroupView) {
    return group.deployments.map((dep) => ({
      kind: dep.kind,
      provider: providers.find((item) => item.id === dep.providerId) ?? null,
    }));
  }

  function groupChips(group: ModelGroupView) {
    const { tag } = splitTag(group.alias);
    const routes = pooledRoutes(group);
    const internal = hiddenFrom("api", routes);
    const subscription = routes.some((route) => routePool(route) === "subscription");
    const subscriptionDirect = group.subscriptionDirect && !subscription && !internal && routes.some((route) => routePool(route) === "api");
    if (!tag && !internal && !subscription && !subscriptionDirect) return null;
    return (
      <>
        {subscription ? <SubscriptionBadge /> : null}
        {subscriptionDirect ? (
          <Chip size="sm" variant="soft" className="whitespace-nowrap" title={t("subscriptionDirectBadgeHint")}>
            {t("subscriptionDirectBadge")}
          </Chip>
        ) : null}
        {internal ? <InternalBadge /> : null}
        {tag ? (
          <Chip size="sm" variant="soft" color="warning" className="whitespace-nowrap">
            {tCatalog("tag", { tag })}
          </Chip>
        ) : null}
      </>
    );
  }

  function openDialog(group: ModelGroupView | null) {
    setEditing(group);
    setDialogKey((n) => n + 1);
    formState.open();
  }

  function saved(group: ModelGroupView, previousAlias?: string) {
    const renamedFrom = previousAlias && previousAlias !== group.alias ? previousAlias : null;
    setGroups((cur) => {
      const others = renamedFrom
        ? cur
            .filter((g) => g.alias !== renamedFrom && g.alias !== group.alias)
            .map((g) => ({
              ...g,
              overflowGroup: g.overflowGroup === renamedFrom ? group.alias : g.overflowGroup,
              fallbackGroups: g.fallbackGroups.includes(renamedFrom)
                ? [...new Set(g.fallbackGroups.map((item) => (item === renamedFrom ? group.alias : item)).filter((item) => item !== g.alias))]
                : g.fallbackGroups,
            }))
        : cur.filter((g) => g.alias !== group.alias);
      return [...others, group].sort((a, b) => a.alias.localeCompare(b.alias));
    });
  }

  function toggle(group: ModelGroupView) {
    setBusy(group.alias);
    startChange(async () => {
      const result = await setModelGroupEnabledAction({ alias: group.alias, enabled: !group.enabled });
      setBusy(null);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      saved(result);
      toast(t("toasts.enabled", { alias: result.alias, enabled: String(result.enabled) }), { variant: "success" });
    });
  }

  function remove() {
    if (!removing) return;
    const alias = removing.alias;
    setBusy(alias);
    startChange(async () => {
      const result = await deleteModelGroupAction(alias);
      setBusy(null);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      setGroups((cur) => cur.filter((g) => g.alias !== result.alias));
      toast(t("toasts.deleted"), { variant: "success" });
    });
  }

  function groupDetail(group: ModelGroupView) {
    return format.list([group.vendor, group.displayName].filter(Boolean), { type: "unit" });
  }

  function extraNamesList(group: ModelGroupView) {
    const hidden = new Set(group.hiddenExtraNames);
    return format.list(
      group.extraNames.map((name) => t("extraNameDisplay", { name, hidden: String(hidden.has(name)) })),
      { type: "conjunction" },
    );
  }

  function extraNamesLine(group: ModelGroupView) {
    if (!group.extraNames.length) return null;
    return <p className="text-xs break-words text-muted">{t("alsoKnownAs", { names: extraNamesList(group) })}</p>;
  }

  function capabilityDetail(group: ModelGroupView) {
    const capabilities = routedCapabilities(group, providers);
    if (!capabilities || !(capabilities.reported.length || capabilities.guessed.length)) return [];
    return [{ label: tCatalog("capabilities.title"), value: <CapabilityBadges capabilities={capabilities} />, wide: true }];
  }

  function statusChip(group: ModelGroupView) {
    return (
      <Chip size="sm" variant="soft" color={group.enabled ? "success" : "default"} className="whitespace-nowrap">
        {t("enabledState", { enabled: String(group.enabled) })}
      </Chip>
    );
  }

  function menu(group: ModelGroupView) {
    if (!canManage) return null;
    const items: RowMenuItem<GroupAction>[] = [
      { id: "edit", label: tCommon("edit"), icon: Pencil },
      { id: "toggle", label: t("menu.toggle", { enabled: String(group.enabled) }), icon: group.enabled ? PowerOff : Power },
      { id: "delete", label: tCommon("delete"), icon: Trash2, danger: true },
    ];
    return (
      <RowMenu
        label={t("menu.label", { alias: group.alias })}
        items={items}
        pending={busy === group.alias}
        onAction={(action) => {
          if (action === "edit") openDialog(group);
          if (action === "toggle") toggle(group);
          if (action === "delete") {
            setRemoving(group);
            removeState.open();
          }
        }}
      />
    );
  }

  function routing(row: (typeof rows)[number]) {
    return (
      <div className="min-w-0 space-y-1">
        <p className="text-sm break-words text-foreground">{row.text.sentence}</p>
        {row.text.pricing ? <p className="text-xs break-words text-muted">{row.text.pricing}</p> : null}
      </div>
    );
  }

  function contextLabel(group: ModelGroupView) {
    const range = contextRange(group.deployments.map((dep) => contextWindowOf(providers, dep.providerId, dep.model)));
    return (
      <div className="min-w-0">
        <span className={range.range === "none" ? "text-sm text-muted" : "text-sm whitespace-nowrap"}>{t("contextSummary", range)}</span>
        {range.borrowed === "none" ? null : <p className="text-xs text-muted">{t("contextEstimated", { borrowed: range.borrowed })}</p>}
      </div>
    );
  }

  const createButton = canManage ? (
    <Button onPress={() => openDialog(null)}>
      <Plus size={16} aria-hidden />
      {t("add")}
    </Button>
  ) : null;

  function emptyHint() {
    if (providers.length > 0) return t("empty");
    return t.rich("needProvider", {
      providers: (chunks) => (
        <Link href="/providers" className="text-accent">
          {chunks}
        </Link>
      ),
    });
  }

  return (
    <div className="space-y-5">
      {groups.length === 0 ? (
        <EmptyState
          icon={Network}
          title={t("emptyTitle")}
          description={canManage ? emptyHint() : undefined}
          action={
            canManage && providers.length === 0 ? (
              <Link href="/providers" className="text-sm font-medium text-accent">
                {t("connectProvider")}
              </Link>
            ) : (
              <div className="flex flex-wrap justify-center gap-2">
                <Button variant="secondary" onPress={() => setSearchParams({ tab: null, group: null })}>
                  <BookOpen size={16} aria-hidden />
                  {t("openCatalog")}
                </Button>
                {createButton}
              </div>
            )
          }
        />
      ) : (
        <>
          <p className="max-w-3xl text-sm text-muted">{t("intro")}</p>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto sm:flex-1">
              {searchable ? (
                <SearchField value={query} onChange={search} aria-label={t("search")} className="w-full sm:max-w-sm">
                  <SearchField.Group>
                    <SearchField.SearchIcon />
                    <SearchField.Input placeholder={t("search")} />
                    <SearchField.ClearButton aria-label={tCommon("close")} />
                  </SearchField.Group>
                </SearchField>
              ) : (
                <p className="self-center text-sm text-muted tabular-nums">{t("count", { count: groups.length })}</p>
              )}
              <SearchSelect
                label={tBulk("filter.label")}
                items={routeOptions}
                value={shownRoute}
                onChange={setRouteFilter}
                className="w-full sm:w-56"
              />
            </div>
            {createButton}
          </div>
          {canManage ? <BulkBar rows={visible} selection={selection} filtered={visible.length < groups.length} run={runBulk} /> : null}
          {shown.length === 0 ? (
            <EmptyState icon={Network} title={shownRoute === ALL_ROUTES ? t("noMatches") : tBulk("filter.noMatches")} />
          ) : (
            <>
              <RowCards label={t("tab", { tab: "groups" })}>
                {shown.map((row) => (
                  <RowCard
                    key={row.group.alias}
                    title={
                      canManage ? (
                        <span className="flex items-center gap-3">
                          {rowBox(row.group)}
                          <span className="min-w-0 font-mono break-words">{row.group.alias}</span>
                        </span>
                      ) : (
                        <span className="font-mono">{row.group.alias}</span>
                      )
                    }
                    description={row.group.vendor || row.group.displayName ? groupDetail(row.group) : undefined}
                    aside={
                      <>
                        {statusChip(row.group)}
                        {menu(row.group)}
                      </>
                    }
                    chips={groupChips(row.group)}
                    details={[
                      ...capabilityDetail(row.group),
                      ...(row.group.extraNames.length ? [{ label: t("fields.extraNames"), value: extraNamesList(row.group), wide: true }] : []),
                      { label: t("columns.routing"), value: routing(row), wide: true },
                      { label: t("columns.context"), value: contextLabel(row.group), wide: true },
                    ]}
                  />
                ))}
              </RowCards>
              <Table aria-label={t("tab", { tab: "groups" })} className={TABLE_FROM_LG}>
                <Table.ScrollContainer>
                  <Table.Content
                    aria-label={t("tab", { tab: "groups" })}
                    className="min-w-3xl"
                    sortDescriptor={sort ? descriptorOf(sort) : undefined}
                    onSortChange={(descriptor) => setSort(columnSort(descriptor, sort))}
                  >
                    <Table.Header>
                      {canManage ? (
                        <Table.Column id="select" className="w-12">
                          <span className="sr-only">{tBulk("select.column")}</span>
                        </Table.Column>
                      ) : null}
                      <Table.Column isRowHeader allowsSorting id="alias">
                        {({ sortDirection }) => (
                          <Table.SortableColumnHeader sortDirection={sortDirection}>{t("columns.alias")}</Table.SortableColumnHeader>
                        )}
                      </Table.Column>
                      <Table.Column allowsSorting id="routing">
                        {({ sortDirection }) => (
                          <Table.SortableColumnHeader sortDirection={sortDirection}>{t("columns.routing")}</Table.SortableColumnHeader>
                        )}
                      </Table.Column>
                      <Table.Column allowsSorting id="context">
                        {({ sortDirection }) => (
                          <Table.SortableColumnHeader sortDirection={sortDirection}>{t("columns.context")}</Table.SortableColumnHeader>
                        )}
                      </Table.Column>
                      <Table.Column allowsSorting id="enabled">
                        {({ sortDirection }) => (
                          <Table.SortableColumnHeader sortDirection={sortDirection}>{t("columns.enabled")}</Table.SortableColumnHeader>
                        )}
                      </Table.Column>
                      {canManage ? <Table.Column>{tCommon("actions")}</Table.Column> : null}
                    </Table.Header>
                    <Table.Body>
                      {shown.map((row) => (
                        <Table.Row key={row.group.alias} id={row.group.alias}>
                          {canManage ? <Table.Cell>{rowBox(row.group)}</Table.Cell> : null}
                          <Table.Cell>
                            <div className="min-w-0 space-y-1">
                              <p className="font-mono text-sm font-medium break-words text-foreground">{row.group.alias}</p>
                              {row.group.vendor || row.group.displayName ? (
                                <p className="text-xs break-words text-muted">{groupDetail(row.group)}</p>
                              ) : null}
                              {extraNamesLine(row.group)}
                              {groupChips(row.group) ? <div className="flex flex-wrap gap-1">{groupChips(row.group)}</div> : null}
                              <CapabilityBadges capabilities={routedCapabilities(row.group, providers)} />
                            </div>
                          </Table.Cell>
                          <Table.Cell>
                            <div className="max-w-md">{routing(row)}</div>
                          </Table.Cell>
                          <Table.Cell>{contextLabel(row.group)}</Table.Cell>
                          <Table.Cell>{statusChip(row.group)}</Table.Cell>
                          {canManage ? <Table.Cell>{menu(row.group)}</Table.Cell> : null}
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            </>
          )}
        </>
      )}

      {canManage ? (
        <>
          <ModelGroupDialog
            key={dialogKey}
            state={formState}
            editing={editing}
            providers={providers}
            canManageProviders={canManageProviders}
            models={groups.map((group) => ({
              alias: group.alias,
              label: group.displayName || group.alias,
              role: modelRole([...group.deployments.map((deployment) => deployment.model), group.alias, group.displayName]),
            }))}
            onSaved={saved}
          />
          <ConfirmDialog
            state={removeState}
            title={t("removeConfirm", { alias: removing?.alias ?? "" })}
            description={t("removeHint", { alias: removing?.alias ?? "" })}
            confirmLabel={tCommon("delete")}
            cancelLabel={tCommon("cancel")}
            pending={busy !== null && busy === removing?.alias}
            onConfirm={remove}
          />
        </>
      ) : null}
    </div>
  );
}
