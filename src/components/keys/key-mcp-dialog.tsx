"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Alert, Card, Chip, SearchField, toast, type useOverlayState } from "@heroui/react";
import { Blocks, SearchX, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import FormDialog from "@/components/console/form-dialog";
import { SectionLoading } from "@/components/console/page-status";
import { useErrorToast } from "@/components/console/use-error-toast";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import type { ActionFail } from "@/types/actions";
import type { McpKeyAccess, McpKeyAccessChoice } from "@/types/mcp";
import { KeySwitchField } from "./key-fields";
import { keyMcpDraft, keyMcpView, type KeyMcpDraft, type KeyMcpSave } from "./key-mcp-access";
import KeyMcpServerCard from "./key-mcp-server-card";

const SEARCH_FROM = 6;

export default function KeyMcpDialog({
  state,
  keyId,
  keyName,
  onLoad,
  onSave,
}: {
  state: ReturnType<typeof useOverlayState>;
  keyId: string | null;
  keyName: string;
  onLoad: (keyId: string) => Promise<McpKeyAccess | ActionFail>;
  onSave: (input: KeyMcpSave) => Promise<McpKeyAccess | ActionFail>;
}) {
  const t = useTranslations("Keys.mcp");
  const tCommon = useTranslations("Common");
  const showError = useErrorToast();
  const [draft, setDraft] = useState<KeyMcpDraft | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, startSave] = useTransition();

  useEffect(() => {
    if (!keyId) return;
    let active = true;
    settleAction(() => onLoad(keyId)).then((result) => {
      if (!active) return;
      if (isActionFail(result)) {
        showError(result.error);
        setFailed(true);
        return;
      }
      setDraft(keyMcpDraft(result));
    });
    return () => {
      active = false;
    };
  }, [keyId, onLoad, showError]);

  const view = useMemo(() => (draft && (!keyId || draft.access.keyId === keyId) ? keyMcpView(draft) : null), [draft, keyId]);
  const kind = view?.token ? "token" : "key";
  const needle = search.trim().toLowerCase();
  const shown =
    view?.rows.filter(({ server }) => !needle || [server.name, server.description].some((value) => value.toLowerCase().includes(needle))) ?? [];

  function update(choice: McpKeyAccessChoice) {
    setDraft((current) => current && { ...current, choices: { ...current.choices, [choice.serverId]: choice } });
  }

  function include(serverId: string, next: boolean) {
    setDraft((current) => {
      if (!current) return null;
      const ids = current.serverIds.filter((id) => id !== serverId);
      return { ...current, serverIds: next ? [...ids, serverId] : ids };
    });
  }

  function save(close: () => void) {
    const input = view?.input;
    if (!input || input.keyId !== keyId) return;
    startSave(async () => {
      const result = await settleAction(() => onSave(input));
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      setDraft(keyMcpDraft(result));
      toast(t("saved"), { variant: "success" });
      close();
    });
  }

  return (
    <FormDialog
      state={state}
      size="2xl"
      icon={ShieldCheck}
      title={t("title", { name: keyName })}
      description={t("description", { kind })}
      submitLabel={t("save", { count: view?.changeCount ?? 0 })}
      pending={saving}
      isSubmitDisabled={!view?.input}
      onSubmit={save}
    >
      {!draft || !view ? (
        failed ? (
          <Alert status="danger">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Description>{t("loadFailed", { kind })}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : (
          <SectionLoading rows={4} />
        )
      ) : view.rows.length === 0 ? (
        <EmptyState icon={Blocks} title={t("emptyTitle")} description={t("emptyDescription", { kind })} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Chip size="sm" variant="soft" color={view.serverCount ? "success" : "default"}>
              {t("summaryServers", { count: view.serverCount, total: view.rows.length })}
            </Chip>
            <Chip size="sm" variant="soft">
              {t("summaryTools", { count: view.toolCount })}
            </Chip>
            {view.changeCount ? (
              <Chip size="sm" variant="soft" color="accent">
                {t("unsaved", { count: view.changeCount })}
              </Chip>
            ) : null}
          </div>
          <Card variant="secondary">
            <Card.Content className="space-y-3">
              {view.token ? (
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">{t("list.tokenTitle")}</p>
                  <p className="text-sm text-muted">{t("list.tokenHint")}</p>
                </div>
              ) : (
                <KeySwitchField
                  isSelected={view.limited}
                  onChange={(limited) => setDraft({ ...draft, limited })}
                  isDisabled={saving}
                  label={t("list.label")}
                  description={t("list.hint", { limited: String(view.limited) })}
                />
              )}
              {view.listInvalid ? (
                <Alert status="warning">
                  <Alert.Indicator />
                  <Alert.Content>
                    <Alert.Description>{t("list.empty")}</Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : null}
            </Card.Content>
          </Card>
          {view.rows.length >= SEARCH_FROM ? (
            <SearchField value={search} onChange={setSearch} aria-label={t("search")} className="w-full">
              <SearchField.Group>
                <SearchField.SearchIcon />
                <SearchField.Input placeholder={t("search")} />
                <SearchField.ClearButton aria-label={tCommon("close")} />
              </SearchField.Group>
            </SearchField>
          ) : null}
          {shown.length === 0 ? <EmptyState icon={SearchX} title={t("noMatch")} /> : null}
          {shown.map((row) => (
            <KeyMcpServerCard
              key={row.server.serverId}
              row={row}
              kind={kind}
              limited={view.limited}
              saving={saving}
              onInclude={(next) => include(row.server.serverId, next)}
              onChange={update}
            />
          ))}
        </>
      )}
    </FormDialog>
  );
}
