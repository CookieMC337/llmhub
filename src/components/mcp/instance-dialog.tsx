"use client";

import { useState, useTransition } from "react";
import {
  Alert,
  Button,
  Card,
  Description,
  FieldError,
  Input,
  Label,
  ListBox,
  Select,
  Spinner,
  Switch,
  TextField,
  toast,
  type useOverlayState,
} from "@heroui/react";
import { LogIn, PlugZap, Save, Server } from "lucide-react";
import { useTranslations } from "next-intl";
import StepDialog, { type DialogStep } from "@/components/console/step-dialog";
import { useErrorToast } from "@/components/console/use-error-toast";
import { useOrigin } from "@/lib/hooks/use-origin";
import { mcpInstanceEndpointPath } from "@/lib/mcp/endpoint-paths";
import { isActionFail } from "@/lib/http/action-result";
import { MCP_STATIC_AUTH_TYPES } from "@/schemas/mcp";
import type { McpAuthType, McpInstanceTestResult, McpInstanceView, McpServerView } from "@/types/mcp";
import { createMcpInstanceAction, startInstanceOAuthAction, testMcpInstanceAction, updateMcpInstanceAction } from "@/app/(app)/mcp/_action";
import InstanceAuthFields, { instanceAuthReady, type InstanceAuth } from "./instance-auth-fields";
import InstanceTestCard from "./instance-test-card";
import {
  instanceCredentialRole,
  instanceOAuthOffered,
  instanceTestable,
  instanceUrlValid,
  slugProblem,
  suggestedSlug,
  type InstanceScopeOption,
} from "./instance-view";

export type InstanceServer = Pick<
  McpServerView,
  "id" | "name" | "url" | "kind" | "authType" | "authHeader" | "oauthGrant" | "credentialMode" | "credentialFallback" | "enabled"
>;

function initialAuth(editing: McpInstanceView | null, server: InstanceServer, oauth: boolean): McpAuthType {
  const value = editing?.authType ?? server.authType;
  if (value === "oauth") return oauth ? "oauth" : "bearer";
  return MCP_STATIC_AUTH_TYPES.find((type) => type === value) ?? "bearer";
}

export default function InstanceDialog({
  state,
  server,
  editing,
  scopes,
  takenSlugs,
  onSaved,
}: {
  state: ReturnType<typeof useOverlayState>;
  server: InstanceServer;
  editing: McpInstanceView | null;
  scopes: readonly InstanceScopeOption[];
  takenSlugs: readonly string[];
  onSaved: (instance: McpInstanceView) => void;
}) {
  const t = useTranslations("Mcp");
  const tCommon = useTranslations("Common");
  const showError = useErrorToast();
  const origin = useOrigin();
  const oauthOffered = instanceOAuthOffered(server);
  const [scopeKey, setScopeKey] = useState(scopes[0]?.key ?? "");
  const [name, setName] = useState(editing?.name ?? "");
  const [slug, setSlug] = useState(editing?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(Boolean(editing));
  const [baseUrl, setBaseUrl] = useState(editing?.baseUrl ?? "");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [auth, setAuth] = useState<InstanceAuth>({
    authType: initialAuth(editing, server, oauthOffered),
    authHeader: editing?.authHeader ?? "",
    secret: "",
  });
  const [result, setResult] = useState<McpInstanceTestResult | null>(null);
  const [saving, startSave] = useTransition();
  const [testing, startTest] = useTransition();

  const scope = scopes.find((item) => item.key === scopeKey) ?? null;
  const orgId = editing ? editing.orgId : (scope?.orgId ?? null);
  const scopeLabel = editing ? (editing.orgId ? editing.orgLabel : t("instances.scope.platform")) : (scope?.label ?? "");
  const role = instanceCredentialRole(server, orgId);
  const shownSlug = slugTouched ? slug : suggestedSlug(name, takenSlugs);
  const problem = slugProblem(shownSlug, takenSlugs);
  const urlOk = instanceUrlValid(baseUrl);
  const keepsSecret = Boolean(editing?.hasSecret && editing.authType === auth.authType);
  const sentAuth: InstanceAuth = role === "personal" ? { authType: "none", authHeader: "", secret: "" } : auth;
  const authOk = role === "personal" || instanceAuthReady(auth, server, keepsSecret, enabled);
  const addressOk = Boolean(name.trim()) && problem === null && urlOk && (editing !== null || scope !== null);
  const savedOAuth = editing?.authType === "oauth";
  const login = savedOAuth ? editing.oauth : null;
  const canTest =
    instanceTestable(server) && server.enabled && role !== "personal" && urlOk && (auth.authType !== "oauth" ? authOk : Boolean(login));
  const busy = saving || testing;
  const hosted = server.kind === "hosted";

  function patchAuth(patch: Partial<InstanceAuth>) {
    setAuth((current) => ({ ...current, ...patch }));
    setResult(null);
  }

  function test() {
    startTest(async () => {
      const draft =
        auth.authType === "oauth"
          ? undefined
          : { authType: auth.authType, authHeader: auth.authHeader.trim(), secret: auth.secret, baseUrl: baseUrl.trim() };
      const tested = await testMcpInstanceAction({
        serverId: server.id,
        ...(editing ? { instanceId: editing.id } : { orgId }),
        ...(draft ? { draft } : {}),
      });
      if (isActionFail(tested)) {
        showError(tested.error);
        return;
      }
      setResult(tested);
    });
  }

  function save(close: () => void) {
    startSave(async () => {
      const fields = {
        serverId: server.id,
        name: name.trim(),
        slug: shownSlug.trim(),
        description: description.trim(),
        enabled,
        baseUrl: baseUrl.trim(),
        authType: sentAuth.authType,
        authHeader: sentAuth.authHeader.trim(),
        secret: sentAuth.secret,
        clearSecret: false,
      };
      const saved = editing
        ? await updateMcpInstanceAction({ ...fields, instanceId: editing.id })
        : await createMcpInstanceAction({ ...fields, orgId });
      if (isActionFail(saved)) {
        showError(saved.error);
        return;
      }
      onSaved(saved.instance);
      if (saved.instance.authType === "oauth" && saved.instance.enabled && saved.instance.oauth?.status !== "active") {
        const started = await startInstanceOAuthAction({ serverId: server.id, instanceId: saved.instance.id });
        if (!isActionFail(started)) {
          window.location.assign(started.url);
          return;
        }
        showError(started.error);
      }
      toast(t("instances.saved", { name: saved.instance.name }), { variant: "success" });
      if (saved.test && !saved.test.connected) toast.danger(t("errors.code", { code: saved.test.error }));
      close();
    });
  }

  const pinned = shownSlug && problem === null ? `${origin}${mcpInstanceEndpointPath(server.id, shownSlug)}` : "";

  const addressStep: DialogStep = {
    id: "address",
    title: t("instances.dialog.step", { step: "address" }),
    isValid: addressOk,
    content: (
      <>
        {editing || scopes.length <= 1 ? (
          <Card variant="secondary">
            <Card.Content className="space-y-1">
              <p className="text-xs text-muted">{t("instances.scope.label")}</p>
              <p className="text-sm font-medium break-words text-foreground">{scopeLabel}</p>
              <p className="text-xs text-muted">{t("instances.scope.hint", { scope: orgId ? "company" : "platform", company: scopeLabel })}</p>
            </Card.Content>
          </Card>
        ) : (
          <Select fullWidth selectedKey={scopeKey} onSelectionChange={(key) => setScopeKey(String(key))} isDisabled={busy}>
            <Label>{t("instances.scope.label")}</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox aria-label={t("instances.scope.label")}>
                {scopes.map((option) => (
                  <ListBox.Item key={option.key} id={option.key} textValue={option.label}>
                    {option.orgId ? t("instances.scope.company", { company: option.label }) : option.label}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
            <Description>{t("instances.scope.hint", { scope: orgId ? "company" : "platform", company: scopeLabel })}</Description>
          </Select>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField fullWidth isRequired value={name} onChange={setName} maxLength={80} isDisabled={busy}>
            <Label>{t("instances.field.name")}</Label>
            <Input autoComplete="off" placeholder={t("instances.field.namePlaceholder")} />
          </TextField>
          <TextField
            fullWidth
            isRequired
            value={shownSlug}
            onChange={(next) => {
              setSlugTouched(true);
              setSlug(next.toLowerCase());
            }}
            maxLength={40}
            isInvalid={Boolean(shownSlug || slugTouched) && problem !== null}
            isDisabled={busy}
          >
            <Label>{t("instances.field.slug")}</Label>
            <Input autoComplete="off" spellCheck={false} className="font-mono" placeholder="pve-01" />
            {problem && (shownSlug || slugTouched) ? (
              <FieldError>{t("instances.field.slugProblem", { problem })}</FieldError>
            ) : (
              <Description>{t("instances.field.slugHint")}</Description>
            )}
          </TextField>
        </div>
        <TextField fullWidth value={baseUrl} onChange={setBaseUrl} isInvalid={!urlOk} isDisabled={busy}>
          <Label>{t("instances.field.url", { kind: hosted ? "hosted" : "remote" })}</Label>
          <Input
            type="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={hosted ? "https://pve-01.example.com:8006/api2/json" : "https://mcp.example.com/mcp"}
          />
          {urlOk ? (
            <Description>
              {server.url
                ? t("instances.field.urlHint", { url: server.url })
                : t("instances.field.urlRequired", { kind: hosted ? "hosted" : "remote" })}
            </Description>
          ) : (
            <FieldError>{t("instances.field.urlInvalid")}</FieldError>
          )}
        </TextField>
        {pinned ? (
          <div className="min-w-0 space-y-1">
            <p className="text-xs text-muted">{t("instances.dialog.pinned")}</p>
            <code className="block font-mono text-xs break-all text-foreground">{pinned}</code>
          </div>
        ) : null}
        {role === "personal" ? (
          <Alert status="accent">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t("instances.dialog.personalTitle")}</Alert.Title>
              <Alert.Description>{t("instances.dialog.personalHint")}</Alert.Description>
            </Alert.Content>
          </Alert>
        ) : null}
      </>
    ),
  };

  const credentialStep: DialogStep = {
    id: "credentials",
    title: t("instances.dialog.step", { step: "credentials" }),
    description: t("instances.dialog.credentialsHint", { role }),
    optional: editing !== null,
    isValid: authOk,
    content: (
      <>
        <InstanceAuthFields
          value={auth}
          onChange={patchAuth}
          server={server}
          oauthOffered={oauthOffered}
          keepsSecret={keepsSecret}
          isDisabled={busy}
        />
        {auth.authType === "oauth" ? (
          <Card variant="secondary">
            <Card.Content className="items-start gap-3">
              <LogIn size={16} aria-hidden className="mt-0.5 shrink-0 text-accent" />
              <div className="min-w-0 space-y-1">
                <p className="text-sm text-foreground">
                  {t("instances.oauth.state", { state: login ? login.status : savedOAuth ? "none" : "unsaved" })}
                </p>
                {login?.needsScope ? (
                  <p className="text-xs break-words text-warning">{t("oauth.needsScope", { scope: login.needsScope })}</p>
                ) : null}
              </div>
            </Card.Content>
          </Card>
        ) : null}
        {instanceTestable(server) ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" isPending={testing} isDisabled={saving || !canTest} onPress={test}>
              {({ isPending }) => (
                <>
                  {isPending ? <Spinner color="current" size="sm" /> : <PlugZap size={14} aria-hidden />}
                  {t("instances.action", { action: "test" })}
                </>
              )}
            </Button>
            {!server.enabled ? <span className="text-xs text-muted">{t("instances.dialog.serverOff")}</span> : null}
          </div>
        ) : null}
        {result ? <InstanceTestCard result={result} name={name.trim() || shownSlug} /> : null}
      </>
    ),
  };

  const detailStep: DialogStep = {
    id: "details",
    title: t("instances.dialog.step", { step: "details" }),
    optional: true,
    content: (
      <>
        <TextField fullWidth value={description} onChange={setDescription} maxLength={500} isDisabled={busy}>
          <Label>{t("instances.field.description")}</Label>
          <Input autoComplete="off" placeholder={t("instances.field.descriptionPlaceholder")} />
          <Description>{t("instances.field.descriptionHint")}</Description>
        </TextField>
        <Switch isSelected={enabled} onChange={setEnabled} isDisabled={busy}>
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <Label>{t("instances.field.enabled")}</Label>
          </Switch.Content>
          <Description>{t("instances.field.enabledHint")}</Description>
        </Switch>
      </>
    ),
  };

  const steps = role === "personal" ? [addressStep, detailStep] : [addressStep, credentialStep, detailStep];

  return (
    <StepDialog
      state={state}
      size="lg"
      icon={Server}
      title={editing ? t("instances.dialog.editTitle", { name: editing.name }) : t("instances.dialog.addTitle", { server: server.name })}
      description={t("instances.dialog.description", { kind: hosted ? "hosted" : "remote" })}
      steps={steps}
      submitLabel={editing ? tCommon("save") : t("instances.dialog.create")}
      submitIcon={<Save size={16} aria-hidden />}
      pending={saving}
      isSubmitDisabled={testing}
      onSubmit={save}
    />
  );
}
