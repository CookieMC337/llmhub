"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Card, DisclosureGroup, SearchField, Separator, Spinner, toast, useOverlayState } from "@heroui/react";
import { BookOpen, CircleCheck, Network, RefreshCw, Sparkles } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import EmptyState from "@/components/console/empty-state";
import IconTile from "@/components/console/icon-tile";
import PageStatus from "@/components/console/page-status";
import SearchSelect from "@/components/console/search-select";
import StatCard from "@/components/console/stat-card";
import { useErrorToast } from "@/components/console/use-error-toast";
import {
  deleteCatalogGroupsAction,
  loadCatalogAction,
  refreshCatalogAction,
  setCatalogEntryActiveAction,
  setCatalogGroupActiveAction,
  setCatalogGroupAutoRoutesAction,
  setCatalogGroupsActiveAction,
} from "../_action";
import { useActionData } from "@/lib/hooks/use-action-data";
import { useClock } from "@/lib/hooks/use-clock";
import { isActionFail } from "@/lib/http/action-result";
import { catalogEntryKey } from "@/lib/gateway/catalog/model-catalog";
import { MODEL_ROLES } from "@/lib/models/model-role";
import { useSearchParam } from "@/lib/hooks/use-search-param";
import type { ActionFail } from "@/types/actions";
import type { CatalogEntryView, CatalogFamilyView, CatalogGroupView, CatalogView } from "@/types/model-catalog";
import AssignDialog from "./assign-dialog";
import BulkBar from "./bulk-bar";
import CatalogFamily from "./catalog-family";
import type { BulkAction } from "./model-selection";
import { useModelSelection } from "./use-model-selection";

const FILTERS = ["all", "active", "fresh", "missing", "disabled", "unrouted"] as const;
const PAGE_SIZE = 40;
const HOUR_MS = 3_600_000;

type Filter = (typeof FILTERS)[number];

const STANDARD_TAG = "standard";
const ALL_TAGS = "all";
const ALL_ROLES = "all";

function matchesFilter(group: CatalogGroupView, filter: Filter): boolean {
  if (filter === "all") return true;
  if (filter === "unrouted") return group.state !== "missing" && group.routing === "none";
  if (filter === "fresh") return group.state !== "missing" && group.entries.some((entry) => entry.status === "new");
  return group.state === filter;
}

function matchesTag(group: CatalogGroupView, tag: string): boolean {
  if (tag === ALL_TAGS) return true;
  return tag === STANDARD_TAG ? !group.tag : group.tag === tag;
}

function matchesQuery(family: CatalogFamilyView, group: CatalogGroupView, query: string): boolean {
  if (!query) return true;
  return [family.family, family.role, group.alias, group.vendor, group.displayName]
    .concat(group.entries.flatMap((entry) => [entry.upstreamId, entry.providerName]))
    .some((value) => value.toLowerCase().includes(query));
}

function visibleFamilies(families: CatalogFamilyView[], filter: Filter, tag: string, role: string, query: string) {
  return families.flatMap((family) => {
    if (role !== ALL_ROLES && family.role !== role) return [];
    const variants = family.variants.filter(
      (group) => matchesFilter(group, filter) && matchesTag(group, tag) && matchesQuery(family, group, query),
    );
    return variants.length ? [{ ...family, variants }] : [];
  });
}

export default function CatalogTab() {
  const t = useTranslations("ModelCatalog");
  const showError = useErrorToast();
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const now = useClock(30_000);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [tag, setTag] = useState(ALL_TAGS);
  const [role, setRole] = useState(ALL_ROLES);
  const requestedRole = useSearchParam("role");
  const [seenRole, setSeenRole] = useState<string | null | undefined>(undefined);
  if (seenRole !== requestedRole) {
    setSeenRole(requestedRole);
    if (requestedRole && MODEL_ROLES.some((option) => option === requestedRole)) setRole(requestedRole);
  }
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [busy, setBusy] = useState<string | null>(null);
  const [assigning, setAssigning] = useState<{ entry: CatalogEntryView; alias: string } | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const [refreshing, startRefresh] = useTransition();
  const [, startChange] = useTransition();
  const assignState = useOverlayState();
  const page = useActionData(loadCatalogAction);
  const { data: view, setData: setView } = page;

  function apply(result: CatalogView | ActionFail, success?: string) {
    if (isActionFail(result)) {
      showError(result.error);
      return;
    }
    setView(result);
    if (success) toast(success, { variant: "success" });
  }

  function change(key: string, run: () => Promise<CatalogView | ActionFail>) {
    setBusy(key);
    startChange(async () => {
      apply(await run(), t("saved"));
      setBusy(null);
    });
  }

  function refresh() {
    startRefresh(async () => {
      apply(await refreshCatalogAction(), t("refreshed"));
    });
  }

  function openAssign(entry: CatalogEntryView, alias: string) {
    setAssigning({ entry, alias });
    setDialogKey((n) => n + 1);
    assignState.open();
  }

  const families = view?.families ?? [];
  const needle = query.trim().toLowerCase();
  const roles = MODEL_ROLES.filter((option) => families.some((family) => family.role === option));
  const shownRole = roles.some((option) => option === role) ? role : ALL_ROLES;
  const visible = visibleFamilies(families, filter, tag, shownRole, needle);
  const shown = visible.slice(0, limit);
  const aliases = families.flatMap((family) => family.variants);
  const visibleAliases = visible.flatMap((family) => family.variants);
  const selection = useModelSelection(visibleAliases, aliases);

  if (!view) {
    return <PageStatus state={page} stats={3} layout="panels" />;
  }

  async function runBulk(action: BulkAction, targets: string[]) {
    const result =
      action === "delete"
        ? await deleteCatalogGroupsAction({ aliases: targets })
        : await setCatalogGroupsActiveAction({ aliases: targets, enabled: action === "enable" });
    if (!isActionFail(result)) setView(result.view);
    return result;
  }

  const state = view.state;
  const hours = view.refreshMs / HOUR_MS;
  const activeCount = aliases.filter((group) => group.state === "active").length;
  const freshCount = aliases.filter((group) => matchesFilter(group, "fresh")).length;
  const handlers = {
    canManage: view.canManage,
    busy,
    autoRoutesDefault: view.autoRoutesDefault,
    onGroupActive: (alias: string, active: boolean) => change(`group:${alias}`, () => setCatalogGroupActiveAction({ alias, active })),
    onAutoRoutes: (alias: string, autoRoutes: boolean | null) =>
      change(`auto:${alias}`, () => setCatalogGroupAutoRoutesAction({ alias, autoRoutes })),
    onEntryActive: (entry: CatalogEntryView, active: boolean) =>
      change(`entry:${catalogEntryKey(entry)}`, () =>
        setCatalogEntryActiveAction({ providerId: entry.providerId, upstreamId: entry.upstreamId, active }),
      ),
    onAssign: openAssign,
    selection,
  };
  const refreshButton = view.canManage ? (
    <Button isPending={refreshing} onPress={refresh}>
      {({ isPending }) => (
        <>
          {isPending ? <Spinner color="current" size="sm" /> : <RefreshCw size={16} aria-hidden />}
          {t("refresh")}
        </>
      )}
    </Button>
  ) : undefined;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-3xl text-sm text-muted">{t("subtitle")}</p>
        {refreshButton}
      </div>

      {view.canManage ? null : (
        <Alert status="accent">
          <Alert.Content>
            <Alert.Description>{t("readOnly")}</Alert.Description>
          </Alert.Content>
        </Alert>
      )}

      {view.families.length ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <StatCard icon={Network} label={t("stats.aliases")} value={aliases.length} />
          <StatCard icon={CircleCheck} tone="success" label={t("stats.active")} value={activeCount} />
          <StatCard icon={Sparkles} tone={freshCount ? "warning" : "neutral"} label={t("stats.fresh")} value={freshCount} />
        </div>
      ) : null}

      <Card className="flex-row items-start">
        <IconTile icon={RefreshCw} tone={state ? "neutral" : "warning"} />
        <Card.Content className="space-y-1 text-sm">
          <p className="text-foreground">
            {state ? t("lastRefresh", { when: format.relativeTime(new Date(state.refreshedAt), now), hours }) : t("neverRefreshed", { hours })}
          </p>
          {view.jevReady && state?.jev.configured ? (
            <p className="text-muted">
              {t("jev.summary", {
                asked: state.jev.asked,
                matched: state.jev.matched,
                cost: format.number(state.jev.cost, "money"),
              })}
            </p>
          ) : null}
          {view.jevReady && state && state.jev.pending > 0 ? (
            <p className="text-muted">{t("jev.pending", { count: state.jev.pending })}</p>
          ) : null}
        </Card.Content>
      </Card>

      {view.jevReady || !view.canConfigure ? null : (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("jev.missingTitle")}</Alert.Title>
            <Alert.Description>
              {t.rich("jev.missing", {
                link: (chunks) => (
                  <Link href="/settings?tab=catalog" className="text-accent">
                    {chunks}
                  </Link>
                ),
              })}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      )}

      {state?.jev.error ? (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("jev.errorTitle")}</Alert.Title>
            <Alert.Description>{t("jev.error", { code: state.jev.error })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {state?.failed.length ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("failedTitle")}</Alert.Title>
            <Alert.Description>
              <ul className="space-y-1">
                {state.failed.map((failure) => (
                  <li key={failure.providerId}>{t("failed", { name: failure.name, code: failure.code })}</li>
                ))}
              </ul>
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      {view.families.length === 0 ? (
        <EmptyState icon={BookOpen} title={t("emptyTitle")} description={t("empty")} action={refreshButton} />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-4">
            <SearchField
              value={query}
              onChange={(value) => {
                setQuery(value);
                setLimit(PAGE_SIZE);
              }}
              aria-label={t("search")}
              className="w-full max-w-sm"
            >
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder={t("search")} />
                <SearchField.ClearButton aria-label={tCommon("close")} />
              </SearchField.Group>
            </SearchField>
            <SearchSelect
              label={t("filter.label")}
              items={FILTERS.map((option) => ({ id: option, label: t("filter.option", { filter: option }) }))}
              value={filter}
              onChange={(key) => {
                setFilter(key as Filter);
                setLimit(PAGE_SIZE);
              }}
              className="w-full sm:w-56"
            />
            {view.tags.length ? (
              <SearchSelect
                label={t("tagFilter")}
                items={[ALL_TAGS, STANDARD_TAG, ...view.tags].map((option) => ({
                  id: option,
                  label: t("tagOption", { tag: option }),
                }))}
                value={tag}
                onChange={(key) => {
                  setTag(key);
                  setLimit(PAGE_SIZE);
                }}
                className="w-full sm:w-56"
              />
            ) : null}
            {roles.length > 1 ? (
              <SearchSelect
                label={t("roleFilter")}
                items={[ALL_ROLES, ...roles].map((option) => ({ id: option, label: t("roleOption", { role: option }) }))}
                value={shownRole}
                onChange={(key) => {
                  setRole(key);
                  setLimit(PAGE_SIZE);
                }}
                className="w-full sm:w-56"
              />
            ) : null}
          </div>
          {view.canManage ? (
            <BulkBar
              rows={visibleAliases}
              selection={selection}
              filtered={visibleAliases.length < aliases.length}
              shown={shown.flatMap((family) => family.variants.map((group) => group.alias))}
              run={runBulk}
            />
          ) : null}
          {shown.length === 0 ? (
            <EmptyState icon={BookOpen} title={t("noResults")} />
          ) : (
            <Card>
              <Card.Content>
                <DisclosureGroup allowsMultipleExpanded>
                  {shown.map((family, index) => (
                    <div key={family.family}>
                      {index ? <Separator /> : null}
                      <CatalogFamily family={family} handlers={handlers} />
                    </div>
                  ))}
                </DisclosureGroup>
              </Card.Content>
              {visible.length > shown.length ? (
                <Card.Footer>
                  <Button variant="secondary" onPress={() => setLimit((n) => n + PAGE_SIZE)}>
                    {t("more", { count: Math.min(PAGE_SIZE, visible.length - shown.length) })}
                  </Button>
                </Card.Footer>
              ) : null}
            </Card>
          )}
        </div>
      )}

      {view.canManage ? (
        <AssignDialog
          key={dialogKey}
          state={assignState}
          entry={assigning?.entry ?? null}
          current={assigning?.alias ?? ""}
          aliases={view.families.flatMap((family) => family.variants.map((group) => group.alias))}
          onSaved={setView}
        />
      ) : null}
    </div>
  );
}
