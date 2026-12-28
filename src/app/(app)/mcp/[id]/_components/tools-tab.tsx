"use client";

import { useEffect, useState, useTransition } from "react";
import { Alert, Button, Card, Chip, Dropdown, SearchField, Spinner, Switch, Table, toast, useOverlayState } from "@heroui/react";
import { ChevronDown, Download, Info, ListChecks, ListPlus, RefreshCw, Settings2, ShieldCheck, Sparkles, Wrench } from "lucide-react";
import { useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import RowCard, { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { useErrorToast } from "@/components/console/use-error-toast";
import { actionColor } from "@/components/mcp/access-labels";
import { isActionFail } from "@/lib/http/action-result";
import { isToolAction } from "@/lib/mcp/resolve";
import { MCP_ACTIONS } from "@/schemas/mcp";
import { OPENAPI_EXPORT_FORMATS } from "@/schemas/mcp-verify";
import type { McpServerView, McpToolActions } from "@/types/mcp";
import type { McpHostedToolsView, McpVerifyResult, McpVerifySummary } from "@/types/mcp-verify";
import { loadHostedToolsAction, refreshMcpServerAction, saveMcpPermissionsAction, updateMcpServerAction } from "../../_action";
import {
  allowlistOf,
  disabledToolsOf,
  localKind,
  sameActions,
  serverInputOf,
  toolMatches,
  toolRowsOf,
  type ToolRow,
} from "../../_components/server-view";
import ConnectionDialog from "./connection-dialog";
import HostedToolDialog from "./hosted-tool-dialog";
import { openApiHref, verificationCounts } from "./hosted-tool-view";
import VerificationBadge from "./verification-badge";
import VerifyDialog from "./verify-dialog";
import VerifySummary from "./verify-summary";

const SEARCH_FROM = 6;

const UNCLASSIFIED = "none";

const BULK = ["on", "off", "hints", ...MCP_ACTIONS] as const;

type Bulk = (typeof BULK)[number];

export default function ToolsTab({
  server,
  manages,
  verified = null,
  onChanged,
  onVerified,
  onExtend,
}: {
  server: McpServerView;
  manages: boolean;
  verified?: McpVerifySummary | null;
  onChanged: (server: McpServerView) => void;
  onVerified?: (summary: McpVerifySummary | null) => void;
  onExtend?: () => void;
}) {
  const t = useTranslations("Mcp");
  const tCommon = useTranslations("Common");
  const showError = useErrorToast();
  const [off, setOff] = useState<ReadonlySet<string>>(() => new Set(disabledToolsOf(server)));
  const [actions, setActions] = useState<McpToolActions>(server.toolActions);
  const [query, setQuery] = useState("");
  const [saving, startSave] = useTransition();
  const [reloading, startReload] = useTransition();
  const switchable = manages && !localKind(server);
  const savedOff = new Set(disabledToolsOf(server));
  const rows = toolRowsOf(server.tools, off, actions);
  const visible = rows.filter((row) => toolMatches(row, query));
  const savedRows = new Map(toolRowsOf(server.tools, savedOff, server.toolActions).map((row) => [row.name, row]));
  const changed = rows.filter((row) => {
    const saved = savedRows.get(row.name);
    return !saved || saved.enabled !== row.enabled || saved.action !== row.action;
  }).length;
  const allowlistChanged = rows.some((row) => savedOff.has(row.name) === row.enabled);
  const actionsChanged = !sameActions(actions, server.toolActions);
  const suggested = visible.filter((row) => row.hint && !row.action).length;
  const busy = saving || reloading;
  const hostedManaged = manages && server.kind === "hosted";
  const [hosted, setHosted] = useState<McpHostedToolsView | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const verifyState = useOverlayState();
  const connectionState = useOverlayState();
  const details = new Map((hosted?.tools ?? []).map((tool) => [tool.name, tool]));
  const checks = verificationCounts(server.toolVerification);

  useEffect(() => {
    if (!hostedManaged) return;
    let active = true;
    void loadHostedToolsAction({ serverId: server.id }).then((result) => {
      if (active && !isActionFail(result)) setHosted(result);
    });
    return () => {
      active = false;
    };
  }, [hostedManaged, server.id]);

  function verifiedNow(result: McpVerifyResult) {
    setHosted(result.hosted);
    onVerified?.(result.summary);
    onChanged(result.server);
    toast(t("verify.done", { passed: result.summary.passed, failed: result.summary.failed }), {
      variant: result.summary.failed ? "warning" : "success",
    });
  }

  function exportSpec(format: string) {
    const known = OPENAPI_EXPORT_FORMATS.find((item) => item === format);
    if (!known) return;
    const link = document.createElement("a");
    link.href = openApiHref(server.id, known);
    link.click();
  }

  function reset(next: McpServerView) {
    setOff(new Set(disabledToolsOf(next)));
    setActions(next.toolActions);
  }

  function baseAction(name: string) {
    return server.tools.find((tool) => tool.name === name)?.action;
  }

  function classify(names: readonly string[], value: string) {
    setActions((current) => {
      const next = { ...current };
      for (const name of names) {
        const base = baseAction(name);
        if (isToolAction(value) && value !== base) next[name] = value;
        else delete next[name];
      }
      return next;
    });
  }

  function toggle(names: readonly string[], on: boolean) {
    setOff((current) => {
      const next = new Set(current);
      for (const name of names) {
        if (on) next.delete(name);
        else next.add(name);
      }
      return next;
    });
  }

  function bulk(action: Bulk) {
    const names = visible.map((row) => row.name);
    if (action === "on") toggle(names, true);
    else if (action === "off") toggle(names, false);
    else if (action === "hints") {
      setActions((current) => {
        const next = { ...current };
        for (const row of visible) if (row.hint && !row.action) next[row.name] = row.hint;
        return next;
      });
    } else classify(names, action);
  }

  function save() {
    startSave(async () => {
      let latest = server;
      if (allowlistChanged && switchable) {
        const updated = await updateMcpServerAction(serverInputOf(server, allowlistOf(server.tools, off)));
        if (isActionFail(updated)) {
          showError(updated.error);
          return;
        }
        latest = updated.server;
      }
      if (actionsChanged) {
        const saved = await saveMcpPermissionsAction({ serverId: server.id, toolActions: actions });
        if (isActionFail(saved)) {
          onChanged(latest);
          showError(saved.error);
          return;
        }
        latest = saved.server;
      }
      onChanged(latest);
      reset(latest);
      toast(t("server.tools.saved"), { variant: "success" });
    });
  }

  function reload() {
    startReload(async () => {
      const result = await refreshMcpServerAction(server.id);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      onChanged(result.server);
      if (changed === 0) reset(result.server);
      if (result.server.lastError) toast.danger(t("errors.code", { code: result.server.lastError }));
      else toast(t("card.reloaded", { count: result.server.tools.length }), { variant: "success" });
    });
  }

  function onSwitch(row: ToolRow) {
    if (!switchable) {
      return (
        <Chip size="sm" variant="soft" color={row.enabled ? "success" : "default"}>
          {t("server.tools.enabled", { enabled: String(row.enabled) })}
        </Chip>
      );
    }
    return (
      <Switch
        size="sm"
        isSelected={row.enabled}
        onChange={(on) => toggle([row.name], on)}
        isDisabled={busy}
        aria-label={t("form.toggleTool", { name: row.name })}
      >
        <Switch.Content>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
      </Switch>
    );
  }

  function classification(row: ToolRow) {
    const label = row.action ? t("action", { action: row.action }) : t("permissions.unclassified");
    if (!manages) {
      return (
        <Chip size="sm" variant="soft" color={actionColor(row.action)}>
          {label}
        </Chip>
      );
    }
    const options = baseAction(row.name) ? [...MCP_ACTIONS] : [UNCLASSIFIED, ...MCP_ACTIONS];
    return (
      <div className="space-y-1">
        <Dropdown>
          <Button size="sm" variant="tertiary" aria-label={t("permissions.classify", { tool: row.name })} isDisabled={busy}>
            {label}
            <ChevronDown size={14} aria-hidden />
          </Button>
          <Dropdown.Popover>
            <Dropdown.Menu
              aria-label={t("permissions.classify", { tool: row.name })}
              selectionMode="single"
              selectedKeys={[row.action ?? UNCLASSIFIED]}
              onAction={(key) => classify([row.name], String(key))}
            >
              {options.map((option) => {
                const text = isToolAction(option) ? t("action", { action: option }) : t("permissions.unclassified");
                return (
                  <Dropdown.Item key={option} id={option} textValue={text}>
                    {text}
                    <Dropdown.ItemIndicator />
                  </Dropdown.Item>
                );
              })}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
        {row.hint && row.hint !== row.action ? <p className="text-xs text-muted">{t("permissions.serverHint", { action: row.hint })}</p> : null}
      </div>
    );
  }

  function hostedFacts(row: ToolRow) {
    if (!hostedManaged) return null;
    const verification = server.toolVerification?.[row.name];
    const known = details.has(row.name);
    if (!verification && !known) return null;
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <VerificationBadge verification={verification} />
        {known ? (
          <Button size="sm" variant="ghost" onPress={() => setDetail(row.name)} aria-label={t("toolDetail.open", { name: row.name })}>
            <Info size={14} aria-hidden />
            {t("toolDetail.button")}
          </Button>
        ) : null}
      </div>
    );
  }

  function toolName(row: ToolRow) {
    return (
      <div className="min-w-0">
        <p className="text-sm font-medium break-all text-foreground">{row.title || row.name}</p>
        {row.title ? <p className="font-mono text-xs break-all text-muted">{row.name}</p> : null}
        {row.description ? <p className="text-xs break-words text-muted">{row.description}</p> : null}
        {hostedFacts(row)}
      </div>
    );
  }

  const reloadButton =
    manages && server.kind === "remote" ? (
      <Button size="sm" variant="secondary" isPending={reloading} isDisabled={saving || !server.enabled} onPress={reload}>
        {({ isPending }) => (
          <>
            {isPending ? <Spinner color="current" size="sm" /> : <RefreshCw size={14} aria-hidden />}
            {t("server.tools.reload")}
          </>
        )}
      </Button>
    ) : null;

  const verifyButton = hostedManaged ? (
    <Button size="sm" variant="secondary" isDisabled={busy || !server.enabled} onPress={verifyState.open}>
      <ShieldCheck size={14} aria-hidden />
      {t("verify.button")}
    </Button>
  ) : null;

  const connectionButton = hostedManaged ? (
    <Button size="sm" variant="secondary" isDisabled={busy || !hosted} onPress={connectionState.open}>
      <Settings2 size={14} aria-hidden />
      {t("connection.button")}
    </Button>
  ) : null;

  const exportMenu = hostedManaged ? (
    <Dropdown>
      <Button size="sm" variant="secondary" isDisabled={busy}>
        <Download size={14} aria-hidden />
        {t("export.button")}
        <ChevronDown size={14} aria-hidden />
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu aria-label={t("export.button")} onAction={(key) => exportSpec(String(key))}>
          {OPENAPI_EXPORT_FORMATS.map((format) => {
            const text = t("export.format", { format });
            return (
              <Dropdown.Item key={format} id={format} textValue={text}>
                {text}
              </Dropdown.Item>
            );
          })}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  ) : null;

  const extendButton =
    manages && onExtend && server.kind === "hosted" ? (
      <Button size="sm" variant="secondary" isDisabled={saving} onPress={onExtend}>
        <ListPlus size={14} aria-hidden />
        {t("server.menuItem", { action: "extend" })}
      </Button>
    ) : null;

  if (server.tools.length === 0) {
    return (
      <EmptyState
        icon={Wrench}
        title={t("server.tools.emptyTitle")}
        description={t("server.tools.emptyHint", { manage: String(manages && server.kind === "remote") })}
        action={reloadButton ?? extendButton ?? undefined}
      />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">{t("server.tools.hint")}</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        {server.tools.length >= SEARCH_FROM ? (
          <SearchField value={query} onChange={setQuery} aria-label={t("permissions.search")} className="w-full sm:max-w-xs">
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input placeholder={t("permissions.search")} />
              <SearchField.ClearButton aria-label={tCommon("close")} />
            </SearchField.Group>
          </SearchField>
        ) : null}
        <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
          {manages ? (
            <Dropdown>
              <Button size="sm" variant="secondary" isDisabled={busy || visible.length === 0}>
                <ListChecks size={14} aria-hidden />
                {t("server.tools.bulkLabel")}
                <ChevronDown size={14} aria-hidden />
              </Button>
              <Dropdown.Popover placement="bottom end">
                <Dropdown.Menu
                  aria-label={t("server.tools.bulkLabel")}
                  onAction={(key) => {
                    const action = BULK.find((item) => item === key);
                    if (action) bulk(action);
                  }}
                >
                  {BULK.filter((action) => (action === "on" || action === "off" ? switchable : action === "hints" ? suggested > 0 : true)).map(
                    (action) => {
                      const text = t("server.tools.bulk", { action });
                      return (
                        <Dropdown.Item key={action} id={action} textValue={text}>
                          {text}
                        </Dropdown.Item>
                      );
                    },
                  )}
                </Dropdown.Menu>
              </Dropdown.Popover>
            </Dropdown>
          ) : null}
          {reloadButton}
          {verifyButton}
          {connectionButton}
          {exportMenu}
          {extendButton}
        </div>
      </div>
      {verified ? <VerifySummary summary={verified} onDismiss={() => onVerified?.(null)} /> : null}
      {hostedManaged && !verified && server.toolVerification && (checks.passed || checks.failed) ? (
        <p className="text-sm text-muted">{t("verify.stored", { passed: checks.passed, failed: checks.failed, untested: checks.untested })}</p>
      ) : null}
      {manages && suggested ? (
        <Alert status="accent">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t("permissions.suggestions", { count: suggested })}</Alert.Description>
          </Alert.Content>
          <Button size="sm" variant="secondary" onPress={() => bulk("hints")} isDisabled={busy}>
            <Sparkles size={14} aria-hidden />
            {t("permissions.applySuggestions")}
          </Button>
        </Alert>
      ) : null}
      {changed ? (
        <Card variant="secondary">
          <Card.Content className="flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-foreground">{t("server.tools.unsaved", { count: changed })}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="tertiary" isDisabled={saving} onPress={() => reset(server)}>
                {t("server.tools.discard")}
              </Button>
              <Button size="sm" isPending={saving} isDisabled={reloading} onPress={save}>
                {({ isPending }) => (
                  <>
                    {isPending ? <Spinner color="current" size="sm" /> : null}
                    {t("server.tools.save")}
                  </>
                )}
              </Button>
            </div>
          </Card.Content>
        </Card>
      ) : null}
      {visible.length === 0 ? (
        <p className="text-sm text-muted">{t("permissions.noMatches")}</p>
      ) : (
        <>
          <RowCards label={t("form.tools")}>
            {visible.map((row) => (
              <RowCard
                key={row.name}
                title={<span className="break-all">{row.title || row.name}</span>}
                description={
                  row.title || row.description ? (
                    <span className="flex flex-col gap-1">
                      {row.title ? <span className="font-mono text-xs break-all">{row.name}</span> : null}
                      {row.description ? <span className="text-xs break-words">{row.description}</span> : null}
                    </span>
                  ) : undefined
                }
                aside={onSwitch(row)}
                details={[
                  { label: t("server.tools.columns", { column: "classification" }), value: classification(row), wide: true },
                  ...(hostedFacts(row) ? [{ label: t("server.tools.columns", { column: "check" }), value: hostedFacts(row), wide: true }] : []),
                ]}
              />
            ))}
          </RowCards>
          <Table aria-label={t("form.tools")} className={TABLE_FROM_LG}>
            <Table.ScrollContainer>
              <Table.Content aria-label={t("form.tools")} className="min-w-md">
                <Table.Header>
                  <Table.Column isRowHeader>{t("server.tools.columns", { column: "tool" })}</Table.Column>
                  <Table.Column>{t("server.tools.columns", { column: "on" })}</Table.Column>
                  <Table.Column>{t("server.tools.columns", { column: "classification" })}</Table.Column>
                </Table.Header>
                <Table.Body>
                  {visible.map((row) => (
                    <Table.Row key={row.name} id={row.name}>
                      <Table.Cell>{toolName(row)}</Table.Cell>
                      <Table.Cell>{onSwitch(row)}</Table.Cell>
                      <Table.Cell>{classification(row)}</Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        </>
      )}
      {hostedManaged ? (
        <>
          <VerifyDialog state={verifyState} server={server} onVerified={verifiedNow} />
          {hosted && connectionState.isOpen ? (
            <ConnectionDialog
              state={connectionState}
              hosted={hosted}
              onSaved={(next) => {
                setHosted(next);
                toast(t("connection.saved"), { variant: "success" });
              }}
            />
          ) : null}
          <HostedToolDialog
            tool={detail ? (details.get(detail) ?? null) : null}
            isOpen={detail !== null}
            onOpenChange={(open) => {
              if (!open) setDetail(null);
            }}
          />
        </>
      ) : null}
    </div>
  );
}
