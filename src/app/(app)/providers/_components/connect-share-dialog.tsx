"use client";

import { useState, useTransition, type ReactNode } from "react";
import {
  Alert,
  Card,
  Checkbox,
  Chip,
  Description,
  Fieldset,
  Input,
  Label,
  ListBox,
  NumberField,
  Select,
  Switch,
  TextField,
  toast,
  useOverlayState,
} from "@heroui/react";
import { Gauge, Plug, Eye, ScanSearch, Share2, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import StepDialog, { type DialogStep } from "@/components/console/step-dialog";
import { PlanBadge } from "@/components/console/subscription-badge";
import { useErrorToast } from "@/components/console/use-error-toast";
import { kindIcon } from "@/components/providers/kind-icons";
import { StepUpDialog } from "@/components/security/step-up-dialog";
import { formats } from "@/i18n/formats";
import { CONNECT_MAX_CEILING } from "@/lib/connect/protocol";
import { isActionFail } from "@/lib/http/action-result";
import { CONNECT_BUDGET_PERIODS, CONNECT_LABEL_MAX, CONNECT_MAX_RPM } from "@/schemas/connect";
import type { ConnectBudgetPeriod, ConnectShareCreated, ConnectShareView, ShareableAccount } from "@/types/connect";
import { createConnectShareAction, updateConnectShareAction } from "../_action";
import ConnectPrivacyChips from "./connect-privacy-chips";
import { CEILING_OPTIONS, reservePercent, sharedAccountIds } from "./connect-view";

export default function ConnectShareDialog({
  state,
  editing,
  accounts,
  gatewayLogs,
  platformPii,
  onCreated,
  onSaved,
}: {
  state: ReturnType<typeof useOverlayState>;
  editing: ConnectShareView | null;
  accounts: ShareableAccount[];
  gatewayLogs: boolean;
  platformPii: boolean;
  onCreated: (result: ConnectShareCreated) => void;
  onSaved: (share: ConnectShareView) => void;
}) {
  const t = useTranslations("HubConnect.share");
  const tProviders = useTranslations("Providers");
  const format = useFormatter();
  const showError = useErrorToast();
  const settings = editing?.settings ?? null;
  const [label, setLabel] = useState(editing?.label ?? "");
  const [selected, setSelected] = useState<string[]>(() => {
    const known = new Set(accounts.map((account) => account.providerId));
    return editing ? editing.accounts.map((account) => account.providerId).filter((id) => known.has(id)) : [];
  });
  const [ceiling, setCeiling] = useState<number>(editing?.usageCeiling ?? CONNECT_MAX_CEILING);
  const [allowApi, setAllowApi] = useState(settings?.allowApi ?? false);
  const [budget, setBudget] = useState(settings?.budget ?? 0);
  const [budgetPeriod, setBudgetPeriod] = useState<ConnectBudgetPeriod>(settings?.budgetPeriod ?? "monthly");
  const [rpm, setRpm] = useState(settings?.rpm ?? 0);
  const [logContent, setLogContent] = useState(settings?.logContent ?? false);
  const [inspectPii, setInspectPii] = useState(settings?.inspectPii ?? platformPii);
  const [saving, startSave] = useTransition();
  const stepUp = useOverlayState();
  const pending = saving || stepUp.isOpen;
  const subscriptions = accounts.filter((account) => account.pool === "subscription");
  const apiProviders = accounts.filter((account) => account.pool === "api");
  const shared = sharedAccountIds(accounts, selected, allowApi);
  const sharesApi = allowApi && apiProviders.some((account) => shared.includes(account.providerId));
  const budgetMissing = sharesApi && !(Math.round(budget * 100) > 0);
  const apiBefore = new Set(
    editing?.settings.allowApi ? editing.accounts.filter((account) => account.pool === "api").map((account) => account.providerId) : [],
  );
  const addsApi = sharesApi && apiProviders.some((account) => shared.includes(account.providerId) && !apiBefore.has(account.providerId));
  const invalid = !label.trim() || shared.length === 0 || budgetMissing;

  function toggle(id: string, checked: boolean) {
    setSelected((current) => (checked ? [...current, id] : current.filter((item) => item !== id)));
  }

  function payload() {
    return {
      label,
      accountIds: shared,
      usageCeiling: ceiling,
      allowApi,
      budget: Number.isFinite(budget) ? budget : 0,
      budgetPeriod,
      rpm: Number.isFinite(rpm) ? rpm : 0,
      logContent,
      ...(platformPii ? { inspectPii } : {}),
    };
  }

  function saved(share: ConnectShareView) {
    onSaved(share);
    toast(t("saved", { label: share.label }), { variant: "success" });
  }

  function save(close: () => void) {
    if (!editing || addsApi) {
      stepUp.open();
      return;
    }
    startSave(async () => {
      const result = await updateConnectShareAction({ id: editing.id, enabled: editing.enabled, ...payload() });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      saved(result);
      close();
    });
  }

  async function confirmWithCode(code: string): Promise<string | null> {
    if (editing) {
      const result = await updateConnectShareAction({ id: editing.id, enabled: editing.enabled, ...payload(), code });
      if (isActionFail(result)) return result.error;
      saved(result);
    } else {
      const result = await createConnectShareAction({ ...payload(), code });
      if (isActionFail(result)) return result.error;
      onCreated(result);
    }
    state.close();
    return null;
  }

  const accountCards = (list: ShareableAccount[]) => (
    <div className="grid gap-2 sm:grid-cols-2">
      {list.map((account) => {
        const picked = selected.includes(account.providerId);
        return (
          <Card
            key={account.providerId}
            variant="secondary"
            className={picked ? "border border-accent bg-accent/8 p-0" : "border border-transparent p-0"}
          >
            <Checkbox
              isSelected={picked}
              isDisabled={pending}
              onChange={(checked) => toggle(account.providerId, checked)}
              className="h-full w-full"
            >
              <Checkbox.Content className="h-full w-full items-center gap-3 p-3">
                <Checkbox.Control>
                  <Checkbox.Indicator />
                </Checkbox.Control>
                <IconTile icon={kindIcon(account.kind)} tone={picked ? "accent" : "neutral"} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-medium break-words text-foreground">{account.account || account.name}</span>
                  <span className="flex flex-wrap items-center gap-1 text-xs font-normal text-muted">
                    {tProviders(account.pool === "api" ? "kindName" : "kindShort", { kind: account.kind })}
                    <PlanBadge plan={account.plan} />
                  </span>
                </span>
              </Checkbox.Content>
            </Checkbox>
          </Card>
        );
      })}
    </div>
  );

  const pickedCount = (list: ShareableAccount[]) => list.filter((account) => selected.includes(account.providerId)).length;

  const accountSection = (legend: string, hint: string, list: ShareableAccount[]) => (
    <Fieldset className="gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Fieldset.Legend>{legend}</Fieldset.Legend>
        <Chip size="sm" variant="soft" className="whitespace-nowrap tabular-nums">
          {t("selectedCount", { selected: pickedCount(list), total: list.length })}
        </Chip>
      </div>
      <Description>{hint}</Description>
      {accountCards(list)}
    </Fieldset>
  );

  const missingNote = (icon: LucideIcon, text: string) => (
    <Card variant="secondary" className="flex-row items-center">
      <IconTile icon={icon} tone="neutral" />
      <p className="min-w-0 flex-1 text-sm text-muted">{text}</p>
    </Card>
  );

  const switchRow = ({
    icon,
    isSelected,
    onChange,
    isDisabled,
    label: rowLabel,
    hint,
  }: {
    icon: LucideIcon;
    isSelected: boolean;
    onChange: (next: boolean) => void;
    isDisabled: boolean;
    label: string;
    hint: string;
  }) => (
    <Card variant="secondary" className={isSelected ? "border border-accent bg-accent/8" : "border border-transparent"}>
      <Switch isSelected={isSelected} onChange={onChange} isDisabled={isDisabled} className="w-full">
        <Switch.Content className="w-full items-start gap-3">
          <span className="max-sm:hidden">
            <IconTile icon={icon} tone={isSelected ? "accent" : "neutral"} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <Label>{rowLabel}</Label>
            <Description>{hint}</Description>
          </span>
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch.Content>
      </Switch>
    </Card>
  );

  const limitRow = (icon: LucideIcon, title: string, hint: string, fields: ReactNode) => (
    <Card variant="secondary">
      <Card.Header className="flex-row items-start gap-3">
        <IconTile icon={icon} tone="neutral" />
        <div className="min-w-0 flex-1">
          <Card.Title>{title}</Card.Title>
          <Card.Description>{hint}</Card.Description>
        </div>
      </Card.Header>
      <Card.Content>{fields}</Card.Content>
    </Card>
  );

  const effect = t("effect", {
    capped: String(Math.round(budget * 100) > 0),
    amount: format.number(Number.isFinite(budget) ? budget : 0, "money"),
    period: budgetPeriod,
    rpm: Number.isFinite(rpm) ? rpm : 0,
  });

  const accountsStep: DialogStep = {
    id: "accounts",
    title: t("step", { step: "accounts" }),
    description: t("stepHint", { step: "accounts" }),
    isValid: label.trim().length > 0,
    content: (
      <>
        <TextField fullWidth value={label} onChange={setLabel} isDisabled={pending} maxLength={CONNECT_LABEL_MAX} isRequired>
          <Label>{t("label")}</Label>
          <Input autoComplete="off" />
          <Description>{t("labelHint")}</Description>
        </TextField>
        {subscriptions.length > 0 ? (
          <>
            {accountSection(t("accounts"), t("accountsHint"), subscriptions)}
            <Select selectedKey={String(ceiling)} onSelectionChange={(key) => setCeiling(Number(key))} isDisabled={pending} fullWidth>
              <Label>{t("ceiling")}</Label>
              <Select.Trigger>
                <Select.Value />
                <Select.Indicator />
              </Select.Trigger>
              <Description>{t("ceilingHint")}</Description>
              <Select.Popover>
                <ListBox aria-label={t("ceiling")}>
                  {CEILING_OPTIONS.map((option) => (
                    <ListBox.Item key={option} id={String(option)} textValue={t("ceilingOption", { reserve: reservePercent(option) })}>
                      {t("ceilingOption", { reserve: reservePercent(option) })}
                      <ListBox.ItemIndicator />
                    </ListBox.Item>
                  ))}
                </ListBox>
              </Select.Popover>
            </Select>
          </>
        ) : (
          missingNote(UserRound, t("noSubscriptions"))
        )}
      </>
    ),
  };

  const apiStep: DialogStep = {
    id: "api",
    title: t("step", { step: "api" }),
    description: t("stepHint", { step: "api" }),
    optional: true,
    isValid: !budgetMissing,
    content:
      apiProviders.length === 0 ? (
        missingNote(Plug, t("noApiProviders"))
      ) : (
        <>
          {switchRow({
            icon: Plug,
            isSelected: allowApi,
            onChange: setAllowApi,
            isDisabled: pending,
            label: t("allowApi"),
            hint: t("allowApiHint"),
          })}
          {allowApi ? (
            <>
              {accountSection(t("apiProviders"), t("apiProvidersHint"), apiProviders)}
              <Fieldset className="gap-2">
                <Fieldset.Legend>{t("limits")}</Fieldset.Legend>
                <Description>{t("limitsHint")}</Description>
                {limitRow(
                  Wallet,
                  t("budget"),
                  t("budgetHint"),
                  <div className="grid gap-3 sm:grid-cols-2 sm:items-start">
                    <NumberField
                      value={budget}
                      onChange={setBudget}
                      minValue={0}
                      formatOptions={formats.number.money}
                      isDisabled={pending}
                      isInvalid={budgetMissing}
                      isRequired={sharesApi}
                      fullWidth
                    >
                      <Label>{t("budgetAmount")}</Label>
                      <NumberField.Group>
                        <NumberField.Input />
                      </NumberField.Group>
                    </NumberField>
                    <Select
                      selectedKey={budgetPeriod}
                      onSelectionChange={(key) => {
                        const next = CONNECT_BUDGET_PERIODS.find((period) => period === key);
                        if (next) setBudgetPeriod(next);
                      }}
                      isDisabled={pending}
                      fullWidth
                    >
                      <Label>{t("budgetPeriod")}</Label>
                      <Select.Trigger>
                        <Select.Value />
                        <Select.Indicator />
                      </Select.Trigger>
                      <Select.Popover>
                        <ListBox aria-label={t("budgetPeriod")}>
                          {CONNECT_BUDGET_PERIODS.map((period) => (
                            <ListBox.Item key={period} id={period} textValue={t("budgetPeriodOption", { period })}>
                              {t("budgetPeriodOption", { period })}
                              <ListBox.ItemIndicator />
                            </ListBox.Item>
                          ))}
                        </ListBox>
                      </Select.Popover>
                    </Select>
                  </div>,
                )}
                {limitRow(
                  Gauge,
                  t("rateLimit"),
                  t("rateLimitHint"),
                  <NumberField
                    value={rpm}
                    onChange={setRpm}
                    minValue={0}
                    maxValue={CONNECT_MAX_RPM}
                    step={1}
                    isDisabled={pending}
                    className="sm:max-w-64"
                    fullWidth
                  >
                    <Label>{t("rpm")}</Label>
                    <NumberField.Group>
                      <NumberField.DecrementButton />
                      <NumberField.Input />
                      <NumberField.IncrementButton />
                    </NumberField.Group>
                    <Description>{t("rpmHint")}</Description>
                  </NumberField>,
                )}
              </Fieldset>
              {budgetMissing ? (
                <Alert status="warning">
                  <Alert.Indicator />
                  <Alert.Content className="min-w-0">
                    <Alert.Title>{t("budgetRequired")}</Alert.Title>
                    <Alert.Description>{t("budgetRequiredHint")}</Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : sharesApi ? (
                <Alert status="accent">
                  <Alert.Indicator>
                    <Wallet size={16} aria-hidden />
                  </Alert.Indicator>
                  <Alert.Content className="min-w-0">
                    <Alert.Title>{effect}</Alert.Title>
                    <Alert.Description>{t("effectHint")}</Alert.Description>
                  </Alert.Content>
                </Alert>
              ) : null}
            </>
          ) : null}
        </>
      ),
  };

  const privacyStep: DialogStep = {
    id: "privacy",
    title: t("step", { step: "privacy" }),
    description: t("stepHint", { step: "privacy" }),
    optional: true,
    content: (
      <>
        {switchRow({
          icon: Eye,
          isSelected: gatewayLogs && logContent,
          onChange: setLogContent,
          isDisabled: pending || !gatewayLogs,
          label: t("logContent"),
          hint: gatewayLogs ? t("logContentHint") : t("logContentOff"),
        })}
        {switchRow({
          icon: ScanSearch,
          isSelected: platformPii && inspectPii,
          onChange: setInspectPii,
          isDisabled: pending || !platformPii,
          label: t("inspectPii"),
          hint: platformPii ? t("inspectPiiHint") : t("inspectPiiOff"),
        })}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">{t("peerSees")}</span>
          <ConnectPrivacyChips logging={gatewayLogs && logContent ? "on" : "off"} pii={platformPii && inspectPii ? "on" : "off"} />
        </div>
      </>
    ),
  };

  return (
    <>
      <StepDialog
        state={state}
        size="lg"
        icon={Share2}
        title={t("title", { mode: editing ? "edit" : "create" })}
        description={t("description")}
        steps={[accountsStep, apiStep, privacyStep]}
        submitLabel={t("submit", { mode: editing ? "edit" : "create" })}
        submitIcon={<Share2 size={16} aria-hidden />}
        pending={pending}
        isSubmitDisabled={invalid}
        onSubmit={save}
      />
      <StepUpDialog
        state={stepUp}
        title={t("stepUpTitle", { mode: editing ? "api" : "create" })}
        description={t("stepUpDescription", { mode: editing ? "api" : "create" })}
        confirmLabel={t("submit", { mode: editing ? "edit" : "create" })}
        onConfirm={confirmWithCode}
      />
    </>
  );
}
