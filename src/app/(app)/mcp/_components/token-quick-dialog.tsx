"use client";

import { useEffect, useState, useTransition } from "react";
import { Button, Card, Description, Input, Label, ListBox, Select, TextField, type useOverlayState } from "@heroui/react";
import { Blocks, KeyRound, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import ChoiceCards from "@/components/console/choice-cards";
import EmptyState from "@/components/console/empty-state";
import FormDialog from "@/components/console/form-dialog";
import { SectionLoading } from "@/components/console/page-status";
import { useErrorToast } from "@/components/console/use-error-toast";
import { ExpiryField } from "@/components/keys/key-fields";
import { isActionFail } from "@/lib/http/action-result";
import type { ActionFail } from "@/types/actions";
import type { McpGrantableServer, McpGrantLevel, McpIssuedToken, McpReadiness } from "@/types/mcp";
import { createMcpTokenAction, loadMcpTokenServersAction, mcpReadinessAction } from "../_action";
import { grantLevelsUpTo, pinnedLevel } from "./token-levels";

const DEFAULT_DAYS = 90;

const SELF = { kind: "self" } as const;

type Offer = { servers: McpGrantableServer[]; readiness: McpReadiness[] };

async function loadOffer(): Promise<Offer | ActionFail> {
  const [servers, readiness] = await Promise.all([loadMcpTokenServersAction(SELF), mcpReadinessAction()]);
  if (isActionFail(servers)) return servers;
  return { servers, readiness: isActionFail(readiness) ? [] : readiness };
}

export default function TokenQuickDialog({
  state,
  onCreated,
  onAdvanced,
}: {
  state: ReturnType<typeof useOverlayState>;
  onCreated: (issued: McpIssuedToken) => void;
  onAdvanced: () => void;
}) {
  const t = useTranslations("McpAccess.quick");
  const tAccess = useTranslations("McpAccess");
  const tCreate = useTranslations("Mcp.tokens.create");
  const showError = useErrorToast();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [serverId, setServerId] = useState("");
  const [level, setLevel] = useState<McpGrantLevel | null>(null);
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [pending, start] = useTransition();
  const isOpen = state.isOpen;
  const servers = offer?.servers ?? [];
  const server = servers.find((item) => item.serverId === serverId) ?? null;
  const levels = server ? grantLevelsUpTo(server.level) : [];
  const chosen = level && levels.includes(level) ? level : server ? pinnedLevel(server) : null;
  const toolsAt = offer?.readiness.find((item) => item.serverId === serverId)?.grant?.toolsAt ?? null;
  const valid = name.trim().length > 0 && Boolean(server) && Boolean(chosen);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    loadOffer().then((result) => {
      if (!active) return;
      if (isActionFail(result)) {
        showError(result.error);
        setFailed(true);
        return;
      }
      setOffer(result);
    });
    return () => {
      active = false;
    };
  }, [isOpen, showError]);

  function submit(close: () => void) {
    if (!server || !chosen) return;
    start(async () => {
      const result = await createMcpTokenAction({
        name: name.trim(),
        target: SELF,
        servers: [{ serverId: server.serverId, access: chosen }],
        knowledgeStoreIds: [],
        systemPermissions: [],
        days,
        allowedIps: [],
      });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      close();
      onCreated(result);
    });
  }

  function hintOf(item: McpGrantLevel): string {
    const hint = t("levelHint", { level: item });
    return toolsAt ? t("levelOption", { hint, count: t("levelCount", { count: toolsAt[item] }) }) : hint;
  }

  return (
    <FormDialog
      state={state}
      size="lg"
      icon={KeyRound}
      title={t("title")}
      description={t("description")}
      submitLabel={t("submit")}
      pending={pending}
      isSubmitDisabled={!valid}
      onSubmit={submit}
    >
      <TextField fullWidth isRequired autoFocus value={name} onChange={setName} maxLength={80} isDisabled={pending}>
        <Label>{tCreate("name")}</Label>
        <Input placeholder={tCreate("namePlaceholder")} />
        <Description>{tCreate("nameHint")}</Description>
      </TextField>
      {!offer ? (
        failed ? (
          <EmptyState icon={Blocks} title={t("noServersTitle")} description={t("noServers")} />
        ) : (
          <SectionLoading rows={2} />
        )
      ) : servers.length === 0 ? (
        <EmptyState icon={Blocks} title={t("noServersTitle")} description={t("noServers")} />
      ) : (
        <>
          <Select
            fullWidth
            isRequired
            placeholder={t("serverPlaceholder")}
            selectedKey={serverId || null}
            onSelectionChange={(key) => {
              setServerId(String(key ?? ""));
              setLevel(null);
            }}
            isDisabled={pending}
          >
            <Label>{t("server")}</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox aria-label={t("server")}>
                {servers.map((item) => (
                  <ListBox.Item key={item.serverId} id={item.serverId} textValue={item.name}>
                    <div className="flex min-w-0 flex-col">
                      <span className="break-words">{item.name}</span>
                      <span className="text-xs text-muted">
                        {tCreate("ceiling", { level: tAccess("level", { level: item.level }), count: item.toolCount })}
                      </span>
                    </div>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
            <Description>{t("serverHint")}</Description>
          </Select>
          {server && chosen ? (
            <ChoiceCards
              label={t("level")}
              value={chosen}
              columns={levels.length === 2 ? 2 : 3}
              options={levels.map((item) => ({ id: item, label: tAccess("level", { level: item }), hint: hintOf(item) }))}
              onChange={setLevel}
              isDisabled={pending}
            />
          ) : null}
        </>
      )}
      <ExpiryField days={days} isDisabled={pending} onChange={setDays} />
      <Card variant="secondary" className="flex-row flex-wrap items-center justify-between">
        <p className="min-w-0 flex-1 basis-56 text-sm text-muted">{t("advanced")}</p>
        <Button size="sm" variant="secondary" onPress={onAdvanced} isDisabled={pending}>
          <SlidersHorizontal size={14} aria-hidden />
          {t("advancedOpen")}
        </Button>
      </Card>
    </FormDialog>
  );
}
