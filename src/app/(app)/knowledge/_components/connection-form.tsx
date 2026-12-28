"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Card, Description, Input, Label, ListBox, Select, Spinner, Switch, TextField, toast } from "@heroui/react";
import { Save } from "lucide-react";
import { useTranslations } from "next-intl";
import CopyButton from "@/components/console/copy-button";
import IconTile from "@/components/console/icon-tile";
import ChoiceCards from "@/components/console/choice-cards";
import { useErrorToast } from "@/components/console/use-error-toast";
import { isActionFail } from "@/lib/http/action-result";
import { S3_PRESET_IDS } from "@/lib/s3/presets";
import { defaultScopesFor, descriptorFor, scopesConfigurable } from "@/lib/rag/sync/oauth-providers";
import { AUTH_MODES, PROVIDER_INFO, secretFieldsFor, usesSignIn } from "@/schemas/knowledge-sync";
import type { ConnectionAuthMode, ConnectionProvider, KnowledgeConnectionView } from "@/types/knowledge";
import type { KnowledgeConnectionList } from "@/types/knowledge-sync";
import { createKnowledgeConnectionAction, updateKnowledgeConnectionAction } from "../_action";
import ConnectionKeyField, { keySummary } from "./connection-key-field";
import { PROVIDER_ICONS, selectKey } from "./connection-meta";

type FieldSpec = {
  key: string;
  kind: "text" | "url" | "select";
  options?: readonly string[];
  required?: boolean | ((mode: ConnectionAuthMode, config: Record<string, string>) => boolean);
  initial?: string;
  modes?: readonly ConnectionAuthMode[];
  when?: (config: Record<string, string>) => boolean;
};

const SIGN_IN: readonly ConnectionAuthMode[] = ["oauth"];

const FIELDS: Record<ConnectionProvider, readonly FieldSpec[]> = {
  s3: [
    { key: "preset", kind: "select", options: S3_PRESET_IDS, initial: "aws" },
    { key: "endpoint", kind: "url" },
    { key: "region", kind: "text", initial: "us-east-1" },
    { key: "addressing", kind: "select", options: ["auto", "path", "virtual-hosted"], initial: "auto" },
    { key: "accessKeyId", kind: "text", required: true },
  ],
  webdav: [
    { key: "flavor", kind: "select", options: ["nextcloud", "webdav"], initial: "nextcloud" },
    { key: "baseUrl", kind: "url", required: true },
    { key: "username", kind: "text", required: true },
  ],
  git: [
    { key: "flavor", kind: "select", options: ["github", "gitlab"], initial: "github" },
    { key: "baseUrl", kind: "url" },
    {
      key: "appType",
      kind: "select",
      options: ["github_app", "oauth_app"],
      initial: "github_app",
      modes: SIGN_IN,
      when: (config) => config.flavor !== "gitlab",
    },
    { key: "clientId", kind: "text", required: true, modes: SIGN_IN },
  ],
  google_drive: [
    { key: "clientId", kind: "text", required: true, modes: SIGN_IN },
    { key: "subject", kind: "text", modes: ["service_account"] },
  ],
  onedrive: [
    { key: "tenantId", kind: "text", required: true },
    { key: "clientId", kind: "text", required: true },
    { key: "thumbprint", kind: "text", modes: ["app_certificate"] },
  ],
  confluence: [
    { key: "flavor", kind: "select", options: ["cloud", "datacenter"], initial: "cloud", modes: ["static"] },
    { key: "baseUrl", kind: "url", required: (mode) => mode === "static" },
    { key: "email", kind: "text", modes: ["static"], required: (_mode, config) => config.flavor === "cloud" },
    { key: "clientId", kind: "text", required: true, modes: SIGN_IN },
  ],
  notion: [{ key: "clientId", kind: "text", required: true, modes: SIGN_IN }],
  wikijs: [{ key: "baseUrl", kind: "url", required: true }],
};

function visibleFields(provider: ConnectionProvider, mode: ConnectionAuthMode, config: Record<string, string>): FieldSpec[] {
  return FIELDS[provider].filter((field) => (!field.modes || field.modes.includes(mode)) && (!field.when || field.when(config)));
}

function requiredField(field: FieldSpec, mode: ConnectionAuthMode, config: Record<string, string>): boolean {
  return typeof field.required === "function" ? field.required(mode, config) : Boolean(field.required);
}

function initialConfig(provider: ConnectionProvider, editing: KnowledgeConnectionView | null): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of FIELDS[provider]) {
    const stored = editing?.config[field.key];
    values[field.key] = typeof stored === "string" ? stored : (field.initial ?? "");
  }
  return values;
}

function scopeList(text: string): string[] {
  return text
    .split(/[\s,]+/)
    .map((scope) => scope.trim())
    .filter(Boolean);
}

function initialScopes(editing: KnowledgeConnectionView | null): string {
  const stored = editing?.config.scopes;
  return Array.isArray(stored) ? stored.filter((scope): scope is string => typeof scope === "string").join(" ") : "";
}

function OptionSelect({
  label,
  value,
  options,
  optionLabel,
  hint,
  onChange,
  isDisabled,
}: {
  label: string;
  value: string;
  options: readonly string[];
  optionLabel: (value: string) => string;
  hint: string;
  onChange: (value: string) => void;
  isDisabled: boolean;
}) {
  return (
    <Select fullWidth selectedKey={value} onSelectionChange={(key) => onChange(String(key))} isDisabled={isDisabled}>
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox aria-label={label}>
          {options.map((option) => (
            <ListBox.Item key={option} id={option} textValue={optionLabel(option)}>
              {optionLabel(option)}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
      {hint ? <Description>{hint}</Description> : null}
    </Select>
  );
}

export default function ConnectionForm({
  storeId,
  provider,
  editing,
  meta,
  onSaved,
  onCancel,
}: {
  storeId: string;
  provider: ConnectionProvider;
  editing: KnowledgeConnectionView | null;
  meta: Pick<KnowledgeConnectionList, "canInternal" | "redirectUri" | "oauthReady">;
  onSaved: (connection: KnowledgeConnectionView) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("KnowledgeSync");
  const showError = useErrorToast();
  const modes = AUTH_MODES[provider];
  const [name, setName] = useState(editing?.name ?? "");
  const [mode, setMode] = useState<ConnectionAuthMode>(editing?.authMode ?? modes[0]!);
  const [config, setConfig] = useState(() => initialConfig(provider, editing));
  const [scopesText, setScopesText] = useState(() => initialScopes(editing));
  const [secret, setSecret] = useState<Record<string, string>>({});
  const [internal, setInternal] = useState(editing?.config.internal === true);
  const [pending, start] = useTransition();
  const info = PROVIDER_INFO[provider];
  const keepsSecret = Boolean(editing?.hasSecret) && editing?.authMode === mode;
  const secretFields = secretFieldsFor(provider, mode);
  const fields = visibleFields(provider, mode, config);
  const signIn = usesSignIn(mode);
  const showScopes = scopesConfigurable(provider, mode, config);
  const defaults = defaultScopesFor(provider, mode, config);
  const always = mode === "oauth" ? (descriptorFor(provider, config)?.requiredScopes ?? []) : [];
  const certificateInKey = mode === "app_certificate" && keySummary("privateKey", secret.privateKey ?? "")?.kind === "certificate";
  const thumbprintMissing = mode === "app_certificate" && !config.thumbprint?.trim() && !certificateInKey && !keepsSecret;
  const missing =
    !name.trim() ||
    fields.some((field) => requiredField(field, mode, config) && !config[field.key]?.trim()) ||
    thumbprintMissing ||
    (!keepsSecret && secretFields.some((field) => !secret[field]?.trim()));
  const modeChoices = modes.map((id) => ({
    id,
    label: t("form.mode", { mode: id, provider }),
    hint: t("form.modeHint", { mode: id, provider }),
  }));

  function chooseMode(next: ConnectionAuthMode) {
    setMode(next);
    if (provider === "confluence" && next === "oauth") setConfig((current) => ({ ...current, flavor: "cloud" }));
  }

  function save() {
    start(async () => {
      const shared = {
        name: name.trim(),
        config: { ...config, scopes: showScopes ? scopeList(scopesText) : [] },
        secret,
        internal,
        authMode: mode,
      };
      const result = editing
        ? await updateKnowledgeConnectionAction({ id: editing.id, ...shared })
        : await createKnowledgeConnectionAction({ ...shared, provider, storeId });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      toast(t("form.saved"), { variant: "success" });
      onSaved(result.connection);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card variant="secondary" className="flex-row items-center">
        <IconTile icon={PROVIDER_ICONS[provider]} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-foreground">{t("providers.name", { provider })}</p>
          <p className="text-xs text-muted">{t("providers.hint", { provider })}</p>
        </div>
      </Card>
      <TextField fullWidth isRequired value={name} onChange={setName} isDisabled={pending} maxLength={80}>
        <Label>{t("form.name")}</Label>
        <Input autoComplete="off" placeholder={t("providers.name", { provider })} />
      </TextField>
      {modes.length > 1 ? (
        <ChoiceCards
          label={t("form.authMode")}
          value={mode}
          options={modeChoices}
          onChange={chooseMode}
          isDisabled={pending}
          columns={modes.length === 3 ? 3 : 2}
        />
      ) : null}
      {fields.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) =>
            field.kind === "select" ? (
              <OptionSelect
                key={field.key}
                label={t("form.field", { field: field.key })}
                value={config[field.key] ?? ""}
                options={field.options ?? []}
                optionLabel={(value) => t("form.option", { field: field.key, value: selectKey(value) })}
                hint={t("form.fieldHint", { field: field.key, provider, mode })}
                onChange={(value) => setConfig((current) => ({ ...current, [field.key]: value }))}
                isDisabled={pending}
              />
            ) : (
              <TextField
                key={field.key}
                fullWidth
                isRequired={requiredField(field, mode, config) || (field.key === "thumbprint" && thumbprintMissing)}
                value={config[field.key] ?? ""}
                onChange={(value) => setConfig((current) => ({ ...current, [field.key]: value }))}
                isDisabled={pending}
              >
                <Label>{t("form.field", { field: field.key })}</Label>
                <Input
                  type={field.kind === "url" ? "url" : "text"}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t("form.placeholder", { field: field.key, provider, flavor: selectKey(config.flavor ?? "") })}
                />
                <Description>{t("form.fieldHint", { field: field.key, provider, mode })}</Description>
              </TextField>
            ),
          )}
        </div>
      ) : null}
      {showScopes ? (
        <TextField fullWidth value={scopesText} onChange={setScopesText} isDisabled={pending}>
          <Label>{t("form.field", { field: "scopes" })}</Label>
          <Input autoComplete="off" spellCheck={false} placeholder={defaults.join(" ")} />
          <Description>
            {[
              t("form.fieldHint", { field: "scopes", provider, mode }),
              defaults.length ? t("form.scopesDefault", { scopes: defaults.join(" ") }) : "",
              always.length ? t("form.scopesAlways", { scopes: always.join(" ") }) : "",
            ]
              .filter(Boolean)
              .join(" ")}
          </Description>
        </TextField>
      ) : null}
      {secretFields.map((field) =>
        field === "privateKey" || field === "serviceAccountKey" ? (
          <ConnectionKeyField
            key={field}
            field={field}
            provider={provider}
            value={secret[field] ?? ""}
            keepsStored={keepsSecret}
            isDisabled={pending}
            onChange={(value) => setSecret((current) => ({ ...current, [field]: value }))}
          />
        ) : (
          <TextField
            key={field}
            fullWidth
            isRequired={!keepsSecret}
            value={secret[field] ?? ""}
            onChange={(value) => setSecret((current) => ({ ...current, [field]: value }))}
            isDisabled={pending}
          >
            <Label>{t("form.field", { field })}</Label>
            <Input type="password" autoComplete="new-password" placeholder={keepsSecret ? t("form.secretKeep") : ""} />
            <Description>{t("form.fieldHint", { field, provider, mode })}</Description>
          </TextField>
        ),
      )}
      {signIn ? (
        meta.oauthReady ? (
          <Card variant="secondary" className="gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium text-foreground">{t("form.redirectUri")}</p>
                <code className="font-mono text-xs break-all text-foreground">{meta.redirectUri}</code>
              </div>
              <CopyButton text={meta.redirectUri} label={t("form.copyRedirect")} variant="secondary" />
            </div>
            <p className="text-xs text-muted">{t("form.redirectHint", { provider })}</p>
          </Card>
        ) : (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t("form.oauthHttpsTitle")}</Alert.Title>
              <Alert.Description>{t("form.oauthHttps")}</Alert.Description>
            </Alert.Content>
          </Alert>
        )
      ) : null}
      {meta.canInternal && info.baseUrl !== "none" && !(provider === "confluence" && mode === "oauth") ? (
        <Alert status="default">
          <Alert.Indicator />
          <Alert.Content className="min-w-0 gap-3">
            <div>
              <Alert.Title>{t("form.internal")}</Alert.Title>
              <Alert.Description>{t("form.internalHint")}</Alert.Description>
            </div>
            <Switch isSelected={internal} onChange={setInternal} isDisabled={pending}>
              <Switch.Content>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <Label>{t("form.internalAllow")}</Label>
              </Switch.Content>
            </Switch>
          </Alert.Content>
        </Alert>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="tertiary" onPress={onCancel} isDisabled={pending}>
          {t("back")}
        </Button>
        <Button onPress={save} isPending={pending} isDisabled={missing}>
          {({ isPending }) => (
            <>
              {isPending ? <Spinner color="current" size="sm" /> : <Save size={16} aria-hidden />}
              {t("form.save")}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
