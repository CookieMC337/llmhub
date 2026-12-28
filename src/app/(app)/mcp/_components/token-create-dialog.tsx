"use client";

import { Fragment, useEffect, useState, useTransition, type ReactNode } from "react";
import {
  Card,
  Checkbox,
  Chip,
  Description,
  Disclosure,
  Input,
  Label,
  ListBox,
  Select,
  Separator,
  TextField,
  type useOverlayState,
} from "@heroui/react";
import { Blocks, KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import MultiPicker from "@/components/console/multi-picker";
import { SectionLoading } from "@/components/console/page-status";
import StepDialog from "@/components/console/step-dialog";
import { useErrorToast } from "@/components/console/use-error-toast";
import { ExpiryField, IpAllowlistField } from "@/components/keys/key-fields";
import SystemPermissionsField from "@/components/mcp/system-permissions-field";
import { invalidIps, splitList } from "@/lib/keys/draft";
import { isActionFail } from "@/lib/http/action-result";
import { levelRank } from "@/lib/mcp/resolve";
import { tokenTargetKey } from "@/lib/mcp/token-target";
import type { Permission } from "@/types/auth";
import type {
  McpGrantableKnowledgeBase,
  McpGrantableServer,
  McpIssuedToken,
  McpRuleAccess,
  McpTokenTarget,
  McpTokenTargetOption,
  SystemPermissionChoice,
} from "@/types/mcp";
import { createMcpTokenAction, loadMcpTokenKnowledgeBasesAction, loadMcpTokenServersAction } from "../_action";
import { pinnedLevel } from "./token-levels";

type Loaded = { key: string; servers: McpGrantableServer[]; knowledgeBases: McpGrantableKnowledgeBase[] };

const TOKEN_LEVELS = ["read", "write", "all", "inherit"] as const satisfies readonly McpRuleAccess[];

const DEFAULT_DAYS = 90;

function withinCeiling(access: McpRuleAccess, server: McpGrantableServer | undefined): boolean {
  if (!server) return false;
  return access === "inherit" || (access !== "none" && levelRank(access) <= levelRank(server.level));
}

function Group({ title, count, hint, children }: { title: string; count: string | null; hint: string; children: ReactNode }) {
  return (
    <Disclosure>
      <Disclosure.Heading>
        <Disclosure.Trigger className="flex w-full items-center gap-3 py-2 text-left">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">{title}</span>
            <span className="block text-xs text-muted">{hint}</span>
          </span>
          {count ? (
            <Chip size="sm" variant="soft" color="accent">
              {count}
            </Chip>
          ) : null}
          <Disclosure.Indicator />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="pt-2 pb-3">{children}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  );
}

function ServerPicker({
  servers,
  chosen,
  onToggle,
  onLevel,
  isDisabled,
}: {
  servers: McpGrantableServer[];
  chosen: Record<string, McpRuleAccess>;
  onToggle: (serverId: string, on: boolean) => void;
  onLevel: (serverId: string, access: McpRuleAccess) => void;
  isDisabled: boolean;
}) {
  const t = useTranslations("Mcp.tokens.create");
  const tAccess = useTranslations("Mcp.access");
  const tQuick = useTranslations("McpAccess.quick");
  return (
    <Card variant="secondary">
      {servers.map((server, index) => {
        const access = chosen[server.serverId];
        const ceiling = tAccess("level", { access: server.level });
        return (
          <Fragment key={server.serverId}>
            {index ? <Separator /> : null}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Checkbox
                className="min-w-0 flex-1 basis-56"
                isSelected={access !== undefined}
                onChange={(on) => onToggle(server.serverId, on)}
                isDisabled={isDisabled}
              >
                <Checkbox.Content>
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <span className="min-w-0">
                    <Label className="break-words">{server.name}</Label>
                    <span className="block text-xs text-muted">{t("ceiling", { level: ceiling, count: server.toolCount })}</span>
                  </span>
                </Checkbox.Content>
              </Checkbox>
              {access !== undefined ? (
                <Select
                  aria-label={t("levelFor", { name: server.name })}
                  className="w-full sm:w-60"
                  selectedKey={access}
                  disabledKeys={TOKEN_LEVELS.filter((level) => !withinCeiling(level, server))}
                  onSelectionChange={(key) => {
                    const next = TOKEN_LEVELS.find((level) => level === key);
                    if (next) onLevel(server.serverId, next);
                  }}
                  isDisabled={isDisabled}
                >
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox aria-label={t("levelFor", { name: server.name })}>
                      {TOKEN_LEVELS.map((level) => {
                        const label = level === "inherit" ? t("levelInherit", { level: ceiling }) : tAccess("level", { access: level });
                        return (
                          <ListBox.Item key={level} id={level} textValue={label}>
                            <div className="flex min-w-0 flex-col">
                              <span>{label}</span>
                              {level === "inherit" ? null : <span className="text-xs text-muted">{tQuick("levelHint", { level })}</span>}
                            </div>
                            <ListBox.ItemIndicator />
                          </ListBox.Item>
                        );
                      })}
                    </ListBox>
                  </Select.Popover>
                </Select>
              ) : null}
            </div>
          </Fragment>
        );
      })}
    </Card>
  );
}

export default function TokenCreateDialog({
  state,
  targets,
  systemChoices,
  onCreated,
}: {
  state: ReturnType<typeof useOverlayState>;
  targets: McpTokenTargetOption[];
  systemChoices: SystemPermissionChoice[];
  onCreated: (issued: McpIssuedToken) => void;
}) {
  const t = useTranslations("Mcp.tokens.create");
  const tSystem = useTranslations("Mcp.system");
  const showError = useErrorToast();
  const [name, setName] = useState("");
  const [target, setTarget] = useState<McpTokenTarget>(targets[0]?.target ?? { kind: "self" });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [chosen, setChosen] = useState<Record<string, McpRuleAccess>>({});
  const [systemPermissions, setSystemPermissions] = useState<Permission[]>([]);
  const [bases, setBases] = useState<string[]>([]);
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [ips, setIps] = useState("");
  const [pending, startCreate] = useTransition();
  const currentKey = tokenTargetKey(target);

  useEffect(() => {
    if (!state.isOpen) return;
    let active = true;
    Promise.all([loadMcpTokenServersAction(target), loadMcpTokenKnowledgeBasesAction(target)]).then(([servers, knowledgeBases]) => {
      if (!active) return;
      const failed = isActionFail(servers) ? servers : isActionFail(knowledgeBases) ? knowledgeBases : null;
      if (failed) showError(failed.error);
      setLoaded({
        key: currentKey,
        servers: isActionFail(servers) ? [] : servers,
        knowledgeBases: isActionFail(knowledgeBases) ? [] : knowledgeBases,
      });
    });
    return () => {
      active = false;
    };
  }, [state.isOpen, currentKey, target, showError]);

  const current = loaded?.key === currentKey ? loaded : null;
  const servers = current?.servers ?? null;
  const knowledgeBases = current?.knowledgeBases ?? [];
  const byId = new Map((servers ?? []).map((server) => [server.serverId, server]));
  const selected = Object.entries(chosen);
  const pickedBases = bases.filter((id) => knowledgeBases.some((base) => base.id === id));
  const offersSystem = target.kind === "self" && systemChoices.length > 0;
  const offersKnowledge = knowledgeBases.length > 0;
  const pickedSystem = offersSystem ? systemPermissions : [];
  const grantsAnything = selected.length > 0 || pickedBases.length > 0 || pickedSystem.length > 0;
  const levelsValid = selected.every(([serverId, access]) => withinCeiling(access, byId.get(serverId)));
  const nothingToGrant = servers !== null && servers.length === 0 && !offersKnowledge && !offersSystem;
  const accessValid =
    name.trim().length > 0 && servers !== null && !nothingToGrant && levelsValid && (selected.length > 0 || offersKnowledge || offersSystem);
  const extrasValid = grantsAnything && levelsValid && invalidIps(ips).length === 0;
  const owner = targets.find((option) => tokenTargetKey(option.target) === currentKey);

  function chooseTarget(key: string) {
    const next = targets.find((option) => tokenTargetKey(option.target) === key);
    if (!next || key === currentKey) return;
    setTarget(next.target);
    setChosen({});
    setSystemPermissions([]);
    setBases([]);
  }

  function toggle(serverId: string, on: boolean) {
    setChosen((current) => {
      const next = { ...current };
      const server = byId.get(serverId);
      if (on) next[serverId] = (server && pinnedLevel(server)) ?? "inherit";
      else delete next[serverId];
      return next;
    });
  }

  function submit(close: () => void) {
    startCreate(async () => {
      const result = await createMcpTokenAction({
        name,
        target,
        servers: selected.map(([serverId, access]) => ({ serverId, access })),
        knowledgeStoreIds: pickedBases,
        days,
        allowedIps: splitList(ips),
        systemPermissions: pickedSystem,
      });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      close();
      onCreated(result);
    });
  }

  const ownerField =
    targets.length > 1 ? (
      <Select fullWidth selectedKey={currentKey} onSelectionChange={(key) => chooseTarget(String(key))} isDisabled={pending}>
        <Label>{t("owner")}</Label>
        <Select.Trigger>
          <Select.Value />
          <Select.Indicator />
        </Select.Trigger>
        <Select.Popover>
          <ListBox aria-label={t("owner")}>
            {targets.map((option) => (
              <ListBox.Item key={tokenTargetKey(option.target)} id={tokenTargetKey(option.target)} textValue={option.label}>
                <div className="min-w-0">
                  <p className="break-words">{option.target.kind === "self" ? t("ownerSelf", { name: option.label }) : option.label}</p>
                  <p className="text-xs text-muted">{t("ownerKind", { kind: option.target.kind, company: option.detail })}</p>
                </div>
                <ListBox.ItemIndicator />
              </ListBox.Item>
            ))}
          </ListBox>
        </Select.Popover>
        <Description>{t("ownerHint")}</Description>
      </Select>
    ) : null;

  const serverSection =
    servers === null ? (
      <SectionLoading rows={3} />
    ) : nothingToGrant ? (
      <EmptyState icon={Blocks} title={t("noServersTitle")} description={t("noServers")} />
    ) : servers.length ? (
      <div className="space-y-2">
        <div className="space-y-1">
          <p className="text-sm font-medium text-foreground">{t("servers")}</p>
          <p className="text-xs text-muted">{t("serversHint")}</p>
        </div>
        <ServerPicker
          servers={servers}
          chosen={chosen}
          onToggle={toggle}
          onLevel={(serverId, access) => setChosen((current) => ({ ...current, [serverId]: access }))}
          isDisabled={pending}
        />
      </div>
    ) : (
      <p className="text-sm text-muted">{t("noServersExtras")}</p>
    );

  return (
    <StepDialog
      state={state}
      size="lg"
      icon={KeyRound}
      title={t("title")}
      description={t("description")}
      submitLabel={t("submit")}
      pending={pending}
      onSubmit={submit}
      steps={[
        {
          id: "access",
          title: t("access"),
          description: t("accessHint"),
          isValid: accessValid,
          content: (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <TextField fullWidth isRequired autoFocus value={name} onChange={setName} maxLength={80} isDisabled={pending}>
                  <Label>{t("name")}</Label>
                  <Input placeholder={t("namePlaceholder")} />
                  <Description>{t("nameHint")}</Description>
                </TextField>
                {ownerField ?? (
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">{t("owner")}</p>
                    <p className="text-sm text-foreground">{t("ownerSelf", { name: owner?.label ?? "" })}</p>
                    <p className="text-xs text-muted">{t("ownerHint")}</p>
                  </div>
                )}
              </div>
              {serverSection}
            </div>
          ),
        },
        {
          id: "extras",
          title: t("extras"),
          description: t("extrasHint"),
          optional: true,
          isValid: extrasValid,
          content: (
            <div className="space-y-1">
              {offersKnowledge ? (
                <>
                  <Group
                    title={t("knowledge")}
                    hint={t("knowledgeHint")}
                    count={pickedBases.length ? t("picked", { count: pickedBases.length }) : null}
                  >
                    <MultiPicker
                      label={t("knowledgeLabel")}
                      description={t("knowledgeFieldHint")}
                      placeholder={t("knowledgeSearch")}
                      searchLabel={t("knowledgeSearch")}
                      emptyLabel={t("knowledgeEmpty")}
                      items={knowledgeBases.map((base) => ({ id: base.id, label: base.name || base.id, detail: base.id }))}
                      selected={pickedBases}
                      onChange={setBases}
                      isDisabled={pending}
                    />
                  </Group>
                  <Separator />
                </>
              ) : null}
              {offersSystem ? (
                <>
                  <Group
                    title={tSystem("step")}
                    hint={tSystem("stepHint")}
                    count={pickedSystem.length ? t("picked", { count: pickedSystem.length }) : null}
                  >
                    <SystemPermissionsField
                      choices={systemChoices}
                      value={systemPermissions}
                      onChange={setSystemPermissions}
                      isDisabled={pending}
                    />
                  </Group>
                  <Separator />
                </>
              ) : null}
              {systemChoices.length > 0 && target.kind !== "self" ? (
                <>
                  <p className="py-2 text-xs text-muted">{tSystem("selfOnly")}</p>
                  <Separator />
                </>
              ) : null}
              <Group title={t("advanced")} hint={t("advancedHint")} count={null}>
                <div className="space-y-4">
                  <ExpiryField days={days} isDisabled={pending} onChange={setDays} />
                  <IpAllowlistField value={ips} isDisabled={pending} onChange={setIps} />
                </div>
              </Group>
            </div>
          ),
        },
      ]}
    />
  );
}
