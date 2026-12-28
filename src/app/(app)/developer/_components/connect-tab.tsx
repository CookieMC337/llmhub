"use client";

import { useState, useTransition, type ReactNode } from "react";
import {
  Alert,
  buttonVariants,
  Card,
  Checkbox,
  CheckboxGroup,
  Description,
  Disclosure,
  InputGroup,
  Label,
  RadioGroup,
  Separator,
  Tabs,
  TextField,
} from "@heroui/react";
import { AppWindow, ArrowRight, Blocks, Braces, KeyRound, Plug, SquareTerminal, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import ChoiceCards from "@/components/console/choice-cards";
import IconTile from "@/components/console/icon-tile";
import PageStatus from "@/components/console/page-status";
import SearchSelect from "@/components/console/search-select";
import { Link } from "@/i18n/routing";
import { useActionData } from "@/lib/hooks/use-action-data";
import { useOrigin } from "@/lib/hooks/use-origin";
import { setSearchParams, useSearchParam } from "@/lib/hooks/use-search-param";
import type { ConnectRoute } from "@/types/api-ref";
import { loadConnectGuideAction } from "../_action";
import {
  CONNECT_GROUPS,
  chatFirst,
  CONNECT_TOOLS,
  connectTool,
  gatewayUrls,
  isLocalOrigin,
  KEY_CHECK_CODES,
  KEY_PLACEHOLDER,
  MODEL_PLACEHOLDER,
  routeModels,
  toolGuide,
  toolProtocol,
  type ConnectGroup,
  type ConnectSdk,
  type ConnectShell,
  type ConnectTool,
  type GuideCode,
  type GuideStep,
} from "@/components/connect/connect-guides";
import { CodeBlock, KeyField, ShellTabs, StepItem, ToolCard, useDetectedShell, ValueRow } from "@/components/connect/connect-parts";
import { isSetupTool, SETUP_MCP_AUTH, SETUP_TOKEN_PLACEHOLDER, type ConnectMcpTarget, type SetupMcpAuth } from "@/lib/tool-setup/manifest";
import QuickSetupCard from "./quick-setup-card";
import { useStoredKey } from "./stored-key";

const GROUP_ICONS: Record<ConnectGroup, LucideIcon> = {
  coding: SquareTerminal,
  apps: AppWindow,
  code: Braces,
  other: Plug,
};

const HELP_TOPICS = ["key", "url", "model", "subscription", "limit", "blocked", "network", "models", "home", "logs"] as const;

type KeyCheck = { key: string; route: ConnectRoute } & ({ ok: true; models: string[] } | { ok: false; code: string });

async function checkKey(key: string, route: ConnectRoute, url: string): Promise<KeyCheck> {
  try {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
    const body = (await res.json().catch(() => null)) as {
      data?: { id?: unknown }[];
      error?: { code?: unknown };
    } | null;
    if (res.ok) {
      const models = (body?.data ?? []).map((entry) => String(entry.id ?? "")).filter(Boolean);
      return { key, route, ok: true, models };
    }
    const code = typeof body?.error?.code === "string" ? body.error.code : "";
    return { key, route, ok: false, code: KEY_CHECK_CODES.find((known) => known === code) ?? "other" };
  } catch {
    return { key, route, ok: false, code: "network" };
  }
}

export default function ConnectTab({ canSeeMcp }: { canSeeMcp: boolean }) {
  const t = useTranslations("Connect");
  const tCommon = useTranslations("Common");
  const origin = useOrigin();
  const page = useActionData(loadConnectGuideAction);
  const tool = connectTool(useSearchParam("tool"));
  const detectedShell = useDetectedShell();
  const [shellChoice, setShellChoice] = useState<ConnectShell | null>(null);
  const [sdk, setSdk] = useState<ConnectSdk>("openai");
  const [routeChoice, setRouteChoice] = useState<{ tool: ConnectTool; route: ConnectRoute } | null>(null);
  const [apiKey, setApiKey] = useStoredKey(false);
  const [modelChoice, setModelChoice] = useState("");
  const [selectedMcpIds, setSelectedMcpIds] = useState<string[]>([]);
  const [mcpAuth, setMcpAuth] = useState<SetupMcpAuth>("oauth");
  const [mcpToken, setMcpToken] = useState("");
  const [check, setCheck] = useState<KeyCheck | null>(null);
  const [checking, startCheck] = useTransition();

  if (!page.data) return <PageStatus state={page} layout="panels" />;

  const data = page.data;
  const hasSubscriptions = data.models.subscription.length > 0;
  const route: ConnectRoute = !hasSubscriptions ? "api" : routeChoice?.tool === tool.id ? routeChoice.route : tool.route;
  const shell = shellChoice ?? detectedShell;
  const protocol = toolProtocol(tool, sdk);
  const urls = gatewayUrls(origin, route);
  const key = apiKey.trim();
  const currentCheck = check && check.key === key && check.route === route ? check : null;
  const models = currentCheck?.ok ? chatFirst(currentCheck.models, data.models) : routeModels(data.models, route);
  const model = models.includes(modelChoice) ? modelChoice : (models[0] ?? MODEL_PLACEHOLDER);
  const guide = toolGuide(tool.id, { origin, route, key: key || KEY_PLACEHOLDER, model, models, shell, sdk });
  const toolName = t(`tools.${tool.id}.name`);
  const local = origin && isLocalOrigin(origin) ? new URL(origin).host : null;
  const setupTool = isSetupTool(tool.id) ? tool.id : null;
  const availableMcp = canSeeMcp ? data.mcpTargets : [];
  const selectedMcp = availableMcp.filter((target) => selectedMcpIds.includes(target.id));

  function targetLabel(target: ConnectMcpTarget): string {
    if (target.kind === "system") return t("quickSetup.mcpSystem");
    if (target.kind === "kb" && !target.storeId) return t("quickSetup.mcpAllKb");
    return target.title;
  }

  const rich = {
    b: (chunks: ReactNode) => <span className="font-semibold text-foreground">{chunks}</span>,
    code: (chunks: ReactNode) => <code className="rounded bg-foreground/5 px-1 font-mono text-xs">{chunks}</code>,
    logs: (chunks: ReactNode) => (
      <Link href="/logs" className="text-accent">
        {chunks}
      </Link>
    ),
    keys: (chunks: ReactNode) => (
      <Link href="/keys" className="text-accent">
        {chunks}
      </Link>
    ),
  };
  const withLogs = data.canSeeLogs ? "yes" : "no";
  const filled = key ? "yes" : "no";

  function runCheck() {
    if (!key || checking) return;
    startCheck(async () => {
      setCheck(await checkKey(key, route, urls.models));
    });
  }

  function stepText(step: GuideStep) {
    if (step.id === "check") return t.rich("check", { ...rich, withLogs });
    return t.rich(`tools.${tool.id}.steps.${step.id}`, {
      ...rich,
      ...step.args,
      model,
      filled,
      shell,
      sdk,
      route,
      key: KEY_PLACEHOLDER,
    });
  }

  const showsPlaceholder =
    !key &&
    guide.steps.some(
      (step) =>
        step.code?.text.includes(KEY_PLACEHOLDER) ||
        step.alt?.code.text.includes(KEY_PLACEHOLDER) ||
        step.fields?.some((field) => field.value === KEY_PLACEHOLDER),
    );

  function codeBlock(code: GuideCode) {
    return <CodeBlock code={code} copyLabel={tCommon("copy")} downloadLabel={t("setup.download")} />;
  }

  const createKeyLink = data.canCreateKey ? (
    <Link href="/keys" className={buttonVariants({ size: "sm", variant: "secondary" })}>
      <KeyRound size={14} aria-hidden />
      {t("access.createKey")}
    </Link>
  ) : null;

  const hasSwitches = tool.protocol === "choice" || tool.shell;

  const settings = (
    <Card render={(props) => <section {...props} />} aria-label={t("settings")} className="min-w-0 gap-5">
      <Card.Content className="gap-5">
        <RadioGroup value={tool.id} onChange={(next) => setSearchParams({ tool: connectTool(next).id })} className="gap-3">
          <Label>{t("pick.title")}</Label>
          {CONNECT_GROUPS.map((group) => {
            const Icon = GROUP_ICONS[group];
            return (
              <div key={group} className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-xs text-muted">
                  <Icon size={14} aria-hidden />
                  {t("group", { group })}
                </p>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
                  {CONNECT_TOOLS.filter((item) => item.group === group).map((item) => (
                    <ToolCard key={item.id} id={item.id} label={t(`tools.${item.id}.name`)} selected={item.id === tool.id} />
                  ))}
                </div>
              </div>
            );
          })}
        </RadioGroup>

        <Separator />

        {hasSubscriptions ? (
          <ChoiceCards
            label={t("access.route")}
            value={route}
            columns={2}
            options={(["subscription", "api"] as const).map((id) => ({
              id,
              label: t("access.routeOption", { route: id }),
              hint: t("access.routeHint", { route: id }),
            }))}
            onChange={(next) => setRouteChoice({ tool: tool.id, route: next })}
          />
        ) : null}

        <ValueRow
          label={t("access.url")}
          value={protocol === "anthropic" ? urls.anthropic : urls.openai}
          hint={t("access.urlHint", { protocol })}
          copyLabel={tCommon("copy")}
          iconOnly
        />

        <Separator />

        <div className="space-y-3">
          <KeyField value={apiKey} onChange={setApiKey} checking={checking} onCheck={runCheck} description={t("access.keyHint")} />
          {currentCheck ? (
            <Alert status={currentCheck.ok ? "success" : "danger"}>
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>{t("result.title", { ok: currentCheck.ok ? "yes" : "no" })}</Alert.Title>
                <Alert.Description>
                  {currentCheck.ok ? t("result.ok", { count: currentCheck.models.length }) : t("result.fail", { code: currentCheck.code })}
                </Alert.Description>
              </Alert.Content>
            </Alert>
          ) : data.keyCount === 0 && !key ? (
            <Alert status="warning">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Title>{t("access.noKey")}</Alert.Title>
                <Alert.Description>{t("access.noKeyHint", { create: data.canCreateKey ? "yes" : "no" })}</Alert.Description>
              </Alert.Content>
              {createKeyLink}
            </Alert>
          ) : (
            createKeyLink
          )}
        </div>

        {tool.needsModel ? (
          models.length ? (
            <SearchSelect
              label={t("access.model")}
              description={t("access.modelHint")}
              items={models.map((id) => ({ id, label: id }))}
              value={model}
              onChange={setModelChoice}
            />
          ) : (
            <div className="space-y-1">
              <p className="text-sm font-medium">{t("access.model")}</p>
              <p className="text-sm text-muted">{t("access.noModels")}</p>
            </div>
          )
        ) : null}

        {setupTool && availableMcp.length > 0 ? (
          <>
            <Separator />
            <div className="space-y-4">
              <CheckboxGroup value={selectedMcpIds} onChange={setSelectedMcpIds}>
                <Label>{t("quickSetup.mcpLabel")}</Label>
                <Description>{t("quickSetup.mcpHint")}</Description>
                {availableMcp.map((target) => (
                  <Checkbox key={target.id} value={target.id}>
                    <Checkbox.Content>
                      <Checkbox.Control>
                        <Checkbox.Indicator />
                      </Checkbox.Control>
                      <Label className="break-words">
                        {targetLabel(target)}{" "}
                        <span className="text-xs font-normal text-muted">({t("quickSetup.mcpTargetKind", { kind: target.kind })})</span>
                      </Label>
                    </Checkbox.Content>
                  </Checkbox>
                ))}
              </CheckboxGroup>
              {selectedMcp.length > 0 ? (
                <>
                  <ChoiceCards
                    label={t("quickSetup.mcpAuth")}
                    value={mcpAuth}
                    columns={3}
                    options={SETUP_MCP_AUTH.map((id) => ({
                      id,
                      label: t("quickSetup.mcpAuthOption", { auth: id }),
                      hint: t("quickSetup.mcpAuthHint", { auth: id }),
                    }))}
                    onChange={setMcpAuth}
                  />
                  {mcpAuth === "token" ? (
                    <TextField fullWidth value={mcpToken} onChange={setMcpToken} type="password">
                      <Label>{t("quickSetup.mcpTokenLabel")}</Label>
                      <InputGroup fullWidth>
                        <InputGroup.Prefix>
                          <KeyRound size={16} aria-hidden />
                        </InputGroup.Prefix>
                        <InputGroup.Input type="password" autoComplete="off" spellCheck={false} placeholder={SETUP_TOKEN_PLACEHOLDER} />
                      </InputGroup>
                      <Description>{t("quickSetup.mcpTokenHint")}</Description>
                    </TextField>
                  ) : null}
                </>
              ) : null}
            </div>
          </>
        ) : null}
      </Card.Content>
    </Card>
  );

  const setup = (
    <Card
      render={(props) => <section {...props} />}
      aria-label={t("setup.title", { tool: toolName })}
      className="min-w-0 gap-5 lg:sticky lg:top-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start"
    >
      <Card.Header className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-56">
          <Card.Title>{t("setup.title", { tool: toolName })}</Card.Title>
          <Card.Description>{t(`tools.${tool.id}.about`)}</Card.Description>
        </div>
        {hasSwitches ? (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {tool.protocol === "choice" ? (
              <Tabs
                selectedKey={sdk}
                onSelectionChange={(next) => setSdk(next === "anthropic" ? "anthropic" : "openai")}
                className="w-fit max-w-full"
              >
                <Tabs.ListContainer>
                  <Tabs.List className="w-fit min-w-0" aria-label={t("setup.sdk")}>
                    {(["openai", "anthropic"] as const).map((id) => (
                      <Tabs.Tab key={id} id={id} className="w-auto whitespace-nowrap">
                        {t("setup.sdkName", { sdk: id })}
                        <Tabs.Indicator />
                      </Tabs.Tab>
                    ))}
                  </Tabs.List>
                </Tabs.ListContainer>
              </Tabs>
            ) : null}
            {tool.shell ? <ShellTabs shell={shell} onChange={setShellChoice} /> : null}
          </div>
        ) : null}
      </Card.Header>
      <Card.Content className="gap-5">
        {setupTool ? (
          <>
            <QuickSetupCard
              tool={setupTool}
              toolName={toolName}
              origin={origin}
              route={route}
              apiKey={key}
              model={model}
              models={models}
              shell={shell}
              onShellChange={setShellChoice}
              mcpTargets={selectedMcp}
              mcpAuth={mcpAuth}
              mcpToken={mcpToken}
            />
            <Separator />
          </>
        ) : null}
        {showsPlaceholder ? (
          <p className="flex items-start gap-2 text-xs text-muted">
            <KeyRound size={14} aria-hidden className="mt-px shrink-0" />
            <span>{t("setup.replaceKey", { placeholder: KEY_PLACEHOLDER })}</span>
          </p>
        ) : null}
        <ol className="space-y-5" aria-label={t("setup.title", { tool: toolName })}>
          {guide.steps.map((step, index) => (
            <StepItem key={step.id} index={index}>
              <p className="text-sm text-foreground">{stepText(step)}</p>
              {step.code ? codeBlock(step.code) : null}
              {step.fields ? (
                <Card variant="secondary">
                  {step.fields.map((field) => (
                    <ValueRow
                      key={field.id}
                      label={t(`tools.${tool.id}.fields.${field.id}`)}
                      value={field.value}
                      copyLabel={tCommon("copy")}
                      iconOnly
                    />
                  ))}
                </Card>
              ) : null}
              {step.alt ? (
                <>
                  <p className="text-sm text-muted">{t.rich(`tools.${tool.id}.alt.${step.alt.id}`, rich)}</p>
                  {codeBlock(step.alt.code)}
                </>
              ) : null}
            </StepItem>
          ))}
        </ol>

        {guide.notes.length ? (
          <>
            <Separator />
            <div className="space-y-2">
              <p className="text-sm font-medium">{t("setup.notes")}</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
                {guide.notes.map((note) => (
                  <li key={note}>
                    {note === "persist" ? t("persist", { shell }) : t.rich(`tools.${tool.id}.notes.${note}`, { ...rich, sdk, route })}
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : null}
      </Card.Content>
    </Card>
  );

  const help = (
    <Card render={(props) => <section {...props} />} aria-label={t("help.title")} className="py-1">
      <Disclosure>
        <Disclosure.Heading className="min-w-0">
          <Disclosure.Trigger className="flex w-full min-w-0 items-center gap-3 py-2 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{t("help.title")}</span>
              <span className="block text-xs text-muted">{t("help.description")}</span>
            </span>
            <Disclosure.Indicator />
          </Disclosure.Trigger>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body>
            <dl className="space-y-4 pt-2 pb-3">
              {HELP_TOPICS.filter((topic) => topic !== "subscription" || hasSubscriptions).map((topic) => (
                <div key={topic} className="space-y-1">
                  <dt className="text-sm font-medium break-words">{t(`help.topics.${topic}.title`)}</dt>
                  <dd className="text-sm text-muted">{t.rich(`help.topics.${topic}.body`, { ...rich, withLogs })}</dd>
                </div>
              ))}
            </dl>
          </Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>
    </Card>
  );

  const mcpHint = canSeeMcp ? (
    <Card variant="secondary" className="flex-row items-center">
      <IconTile icon={Blocks} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{t("mcpHint.title")}</p>
        <p className="text-xs text-muted">{t("mcpHint.body")}</p>
      </div>
      <Link href="/mcp" aria-label={t("mcpHint.action")} className={buttonVariants({ isIconOnly: true, size: "sm", variant: "secondary" })}>
        <ArrowRight size={16} aria-hidden />
      </Link>
    </Card>
  ) : null;

  return (
    <div className="space-y-5">
      {local ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("local.title", { host: local })}</Alert.Title>
            <Alert.Description>{t("local.body")}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:grid-rows-[auto_1fr]">
        {settings}
        {setup}
        <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-2">
          {help}
          {mcpHint}
        </div>
      </div>
    </div>
  );
}
