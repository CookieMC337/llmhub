"use client";

import { useState, useTransition } from "react";
import { Alert, Button, Card, Chip, Disclosure, Dropdown, Surface, Table, toast, useOverlayState } from "@heroui/react";
import { KeyRound, MoreHorizontal, Plus } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import ConfirmDialog from "@/components/console/confirm-dialog";
import CopyButton from "@/components/console/copy-button";
import EmptyState from "@/components/console/empty-state";
import RowCard, { RowCards, TABLE_FROM_LG } from "@/components/console/row-cards";
import { StepUpDialog } from "@/components/security/step-up-dialog";
import { issuerHost } from "@/lib/auth/oidc-presets";
import { useActionData } from "@/lib/hooks/use-action-data";
import { isActionFail } from "@/lib/http/action-result";
import type { IdentityProviderView } from "@/types/identity-providers";
import {
  deleteIdentityProviderAction,
  issueScimTokenAction,
  loadSignInSettingsAction,
  revokeLegacyScimAction,
  revokeScimTokenAction,
  setIdentityProviderEnabledAction,
} from "../_action";
import IdentityProviderDialog from "./identity-provider-dialog";
import ProviderRolesDialog from "./provider-roles";
import { companyName, providerStatus, providerSummary } from "./provider-summary";
import { SettingsLead } from "./save-bar";
import { SettingSection } from "./setting-fields";
import { useSignInError } from "./sign-in-errors";
import TabState from "./tab-state";

const STATUS_COLOR = { active: "success", disabled: "default", incomplete: "warning" } as const;

type IssuedToken = { providerId: string; name: string; token: string };

function CopyUrl({ url, label }: { url: string; label: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Card variant="secondary" className="min-w-0 flex-1">
        <Card.Content>
          <code className="font-mono text-xs break-all">{url}</code>
        </Card.Content>
      </Card>
      <CopyButton text={url} label={label} variant="secondary" />
    </div>
  );
}

export default function SignInTab() {
  const t = useTranslations("Settings.signIn");
  const format = useFormatter();
  const showError = useSignInError();
  const page = useActionData(loadSignInSettingsAction);
  const { data: view, setData } = page;
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState<IdentityProviderView | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const [issued, setIssued] = useState<IssuedToken | null>(null);
  const editor = useOverlayState();
  const rolesDialog = useOverlayState();
  const removal = useOverlayState();
  const issueStepUp = useOverlayState();
  const revokeStepUp = useOverlayState();
  const legacyStepUp = useOverlayState();

  if (!view) return <TabState state={page} />;

  const current = selected ? (view.providers.find((provider) => provider.id === selected.id) ?? selected) : null;
  const company = (provider: IdentityProviderView) => companyName(provider, view.orgs);

  function openEditor(provider: IdentityProviderView | null) {
    setSelected(provider);
    setEditorKey((key) => key + 1);
    editor.open();
  }

  function act(provider: IdentityProviderView, action: string) {
    setSelected(provider);
    if (action === "edit") openEditor(provider);
    if (action === "roles") rolesDialog.open();
    if (action === "scim") issueStepUp.open();
    if (action === "revokeScim") revokeStepUp.open();
    if (action === "delete") removal.open();
    if (action === "toggle") toggle(provider);
  }

  function toggle(provider: IdentityProviderView) {
    start(async () => {
      const result = await setIdentityProviderEnabledAction({ id: provider.id, enabled: !provider.enabled });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      setData(result);
      toast(t("providers.toggled", { enabled: provider.enabled ? "false" : "true", name: provider.name }), { variant: "success" });
    });
  }

  function remove() {
    if (!current) return;
    start(async () => {
      const result = await deleteIdentityProviderAction({ id: current.id });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      setData(result);
      if (issued?.providerId === current.id) setIssued(null);
      toast(t("delete.done", { name: current.name }), { variant: "success" });
    });
  }

  function chips(provider: IdentityProviderView) {
    const status = providerStatus(provider);
    return (
      <>
        <Chip size="sm" variant="soft" color={STATUS_COLOR[status]}>
          {t("providers.status", { status })}
        </Chip>
        {provider.ssoOnly ? (
          <Chip size="sm" variant="soft" color="accent">
            {t("providers.ssoOnly")}
          </Chip>
        ) : null}
        {provider.appRoles ? (
          <Chip size="sm" variant="soft">
            {t("providers.appRoles")}
          </Chip>
        ) : null}
        {provider.scimTokenSet ? (
          <Chip size="sm" variant="soft">
            {t("providers.scim")}
          </Chip>
        ) : null}
      </>
    );
  }

  function actions(provider: IdentityProviderView) {
    if (!view?.canManage) return null;
    const label = t("providers.actions", { name: provider.name });
    return (
      <Dropdown>
        <Button isIconOnly size="sm" variant="ghost" aria-label={label} isDisabled={pending}>
          <MoreHorizontal size={14} aria-hidden />
        </Button>
        <Dropdown.Popover>
          <Dropdown.Menu aria-label={label} onAction={(key) => act(provider, String(key))}>
            <Dropdown.Item id="edit" textValue={t("providers.edit")}>
              {t("providers.edit")}
            </Dropdown.Item>
            <Dropdown.Item id="roles" textValue={t("providers.roles")}>
              {t("providers.roles")}
            </Dropdown.Item>
            <Dropdown.Item id="toggle" textValue={t("providers.toggle", { enabled: provider.enabled ? "true" : "false" })}>
              {t("providers.toggle", { enabled: provider.enabled ? "true" : "false" })}
            </Dropdown.Item>
            {view.canManageScim ? (
              <Dropdown.Item id="scim" textValue={t("scim.issue", { set: provider.scimTokenSet ? "true" : "false" })}>
                {t("scim.issue", { set: provider.scimTokenSet ? "true" : "false" })}
              </Dropdown.Item>
            ) : null}
            {view.canManageScim && provider.scimTokenSet ? (
              <Dropdown.Item id="revokeScim" textValue={t("scim.revoke")} variant="danger">
                {t("scim.revoke")}
              </Dropdown.Item>
            ) : null}
            <Dropdown.Item id="delete" textValue={t("delete.action")} variant="danger">
              {t("delete.action")}
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    );
  }

  function scimDetail(provider: IdentityProviderView) {
    if (!provider.scimTokenAt) return t("scim.state", { set: "false" });
    return t("scim.since", { at: format.dateTime(new Date(provider.scimTokenAt), "medium") });
  }

  const list = view.providers.length ? (
    <>
      <RowCards label={t("providers.title")}>
        {view.providers.map((provider) => (
          <RowCard
            key={provider.id}
            variant="secondary"
            title={provider.name}
            description={t("providers.summary", providerSummary(provider, view.orgs))}
            aside={actions(provider)}
            chips={chips(provider)}
            details={[
              { label: t("providers.columns.company"), value: company(provider) || t("dialog.platform") },
              { label: t("providers.columns.issuer"), value: issuerHost(provider.issuer) },
              { label: t("providers.columns.domains"), value: provider.domains.join(", ") || t("providers.anyDomain"), wide: true },
              { label: t("scim.token"), value: scimDetail(provider), wide: true },
            ]}
          />
        ))}
      </RowCards>
      <Table className={TABLE_FROM_LG}>
        <Table.ScrollContainer>
          <Table.Content aria-label={t("providers.title")}>
            <Table.Header>
              <Table.Column isRowHeader>{t("providers.columns.provider")}</Table.Column>
              <Table.Column>{t("providers.columns.company")}</Table.Column>
              <Table.Column>{t("providers.columns.domains")}</Table.Column>
              <Table.Column>{t("providers.columns.status")}</Table.Column>
              <Table.Column className="text-end">{t("providers.columns.actions")}</Table.Column>
            </Table.Header>
            <Table.Body>
              {view.providers.map((provider) => (
                <Table.Row key={provider.id} id={provider.id}>
                  <Table.Cell>
                    <div className="min-w-0">
                      <p className="text-sm font-medium break-words">{provider.name}</p>
                      <p className="text-xs text-muted break-words">{t("providers.summary", providerSummary(provider, view.orgs))}</p>
                    </div>
                  </Table.Cell>
                  <Table.Cell>
                    <span className="text-sm">{company(provider) || t("dialog.platform")}</span>
                  </Table.Cell>
                  <Table.Cell>
                    <span className="text-sm break-words">{provider.domains.join(", ") || t("providers.anyDomain")}</span>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="flex flex-wrap gap-1">{chips(provider)}</div>
                  </Table.Cell>
                  <Table.Cell>
                    <div className="flex justify-end">{actions(provider)}</div>
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    </>
  ) : (
    <EmptyState
      icon={KeyRound}
      title={t("providers.emptyTitle")}
      description={t("providers.emptyBody")}
      action={
        view.canManage ? (
          <Button onPress={() => openEditor(null)}>
            <Plus size={16} aria-hidden />
            {t("providers.add")}
          </Button>
        ) : null
      }
    />
  );

  return (
    <div className="space-y-8">
      <SettingsLead description={t("description")} canManage={view.canManage} />

      {issued ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content className="min-w-0">
            <Alert.Title>{t("scim.tokenTitle", { name: issued.name })}</Alert.Title>
            <Alert.Description>{t("scim.tokenHint")}</Alert.Description>
            <div className="mt-2 flex min-w-0 items-start gap-2">
              <Surface variant="secondary" className="min-w-0 flex-1 rounded-lg px-3 py-2">
                <code className="font-mono text-sm break-all">{issued.token}</code>
              </Surface>
              <CopyButton text={issued.token} label={t("scim.copy")} variant="secondary" />
            </div>
          </Alert.Content>
          <Button size="sm" variant="secondary" onPress={() => setIssued(null)}>
            {t("scim.dismiss")}
          </Button>
        </Alert>
      ) : null}

      {view.legacyScimToken ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content className="min-w-0">
            <Alert.Title>{t("scim.legacyTitle")}</Alert.Title>
            <Alert.Description>{t("scim.legacyBody")}</Alert.Description>
          </Alert.Content>
          {view.canManageScim ? (
            <Button size="sm" variant="danger-soft" onPress={legacyStepUp.open}>
              {t("scim.revoke")}
            </Button>
          ) : null}
        </Alert>
      ) : null}

      <SettingSection title={t("providers.title")} subtitle={t("providers.subtitle")}>
        {view.providers.length && view.canManage ? (
          <div className="flex justify-end">
            <Button onPress={() => openEditor(null)}>
              <Plus size={16} aria-hidden />
              {t("providers.add")}
            </Button>
          </div>
        ) : null}
        {list}
      </SettingSection>

      <SettingSection title={t("endpoints.title")} subtitle={t("endpoints.subtitle")}>
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("endpoints.callback")}</p>
            <CopyUrl url={view.callbackUrl} label={t("checklist.copyCallback")} />
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("endpoints.logout")}</p>
            <CopyUrl url={view.backchannelLogoutUrl} label={t("checklist.copyLogout")} />
            <p className="text-xs text-muted">{t("checklist.logoutHint")}</p>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-medium">{t("scim.endpoint")}</p>
            <CopyUrl url={view.scimUrl} label={t("scim.copyEndpoint")} />
            <p className="text-xs text-muted">{t("scim.mappingHint")}</p>
          </div>
          {!view.canManageScim ? <p className="text-xs text-muted">{t("scim.manageHint")}</p> : null}
        </div>
      </SettingSection>

      <Disclosure>
        <Disclosure.Heading>
          <Disclosure.Trigger className="flex w-full items-center justify-between gap-2 text-sm text-muted">
            {t("matching.title")}
            <Disclosure.Indicator />
          </Disclosure.Trigger>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body className="pt-3 text-sm text-muted">{t("matching.body")}</Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>

      {view.canManage ? (
        <>
          <IdentityProviderDialog key={editorKey} state={editor} view={view} provider={selected} onSaved={setData} />
          <ProviderRolesDialog state={rolesDialog} provider={current} view={view} onSaved={setData} />
          <ConfirmDialog
            state={removal}
            title={t("delete.title", { name: current?.name ?? "" })}
            description={t("delete.description")}
            confirmLabel={t("delete.action")}
            cancelLabel={t("delete.cancel")}
            pending={pending}
            onConfirm={remove}
            body={
              current ? (
                <div className="space-y-3">
                  <Card variant="secondary">
                    <Card.Header className="flex-row items-start gap-3">
                      <KeyRound size={16} aria-hidden className="mt-0.5 shrink-0 text-accent" />
                      <div className="min-w-0">
                        <Card.Title className="break-words">{current.name}</Card.Title>
                        <Card.Description className="break-words">
                          {t("providers.summary", providerSummary(current, view.orgs))}
                        </Card.Description>
                      </div>
                    </Card.Header>
                  </Card>
                  {current.sessions ? (
                    <Alert status="warning">
                      <Alert.Indicator />
                      <Alert.Content className="min-w-0">
                        <Alert.Description>{t("delete.sessions", { count: current.sessions })}</Alert.Description>
                      </Alert.Content>
                    </Alert>
                  ) : null}
                  {current.scimGroups ? (
                    <Alert status="warning">
                      <Alert.Indicator />
                      <Alert.Content className="min-w-0">
                        <Alert.Description>{t("delete.groups", { count: current.scimGroups })}</Alert.Description>
                      </Alert.Content>
                    </Alert>
                  ) : null}
                  {current.identities ? <p className="text-sm text-muted">{t("delete.identities", { count: current.identities })}</p> : null}
                </div>
              ) : null
            }
          />
        </>
      ) : null}
      {view.canManageScim ? (
        <>
          <StepUpDialog
            state={issueStepUp}
            title={t("scim.issueFor", { set: current?.scimTokenSet ? "true" : "false", name: current?.name ?? "" })}
            description={t("scim.issueDescription", { set: current?.scimTokenSet ? "true" : "false" })}
            confirmLabel={t("scim.issue", { set: current?.scimTokenSet ? "true" : "false" })}
            onConfirm={async (code) => {
              if (!current) return null;
              const result = await issueScimTokenAction({ id: current.id, code });
              if (isActionFail(result)) return result.error;
              setData(result.view);
              setIssued({ providerId: current.id, name: current.name, token: result.scimToken });
              toast(t("scim.issued"), { variant: "success" });
              return null;
            }}
          />
          <StepUpDialog
            state={revokeStepUp}
            danger
            title={t("scim.revokeFor", { name: current?.name ?? "" })}
            description={t("scim.revokeDescription")}
            confirmLabel={t("scim.revoke")}
            onConfirm={async (code) => {
              if (!current) return null;
              const result = await revokeScimTokenAction({ id: current.id, code });
              if (isActionFail(result)) return result.error;
              setData(result);
              if (issued?.providerId === current.id) setIssued(null);
              toast(t("scim.revoked"), { variant: "success" });
              return null;
            }}
          />
          <StepUpDialog
            state={legacyStepUp}
            danger
            title={t("scim.legacyTitle")}
            description={t("scim.revokeDescription")}
            confirmLabel={t("scim.revoke")}
            onConfirm={async (code) => {
              const result = await revokeLegacyScimAction({ code });
              if (isActionFail(result)) return result.error;
              setData(result);
              toast(t("scim.revoked"), { variant: "success" });
              return null;
            }}
          />
        </>
      ) : null}
    </div>
  );
}
