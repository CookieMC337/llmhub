"use client";

import { useEffect, useState, useTransition } from "react";
import { Alert, Button, Card, Chip, Label, ListBox, Modal, Select, Spinner, toast } from "@heroui/react";
import { Cable, Check, Link2, Pencil, Plus, Trash2, Unlink, Zap } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import IconTile from "@/components/console/icon-tile";
import { LoadError, SectionLoading } from "@/components/console/page-status";
import { useErrorToast } from "@/components/console/use-error-toast";
import { useActionData } from "@/lib/hooks/use-action-data";
import { useClock } from "@/lib/hooks/use-clock";
import { setSearchParams, useSearchParam } from "@/lib/hooks/use-search-param";
import { isActionFail } from "@/lib/http/action-result";
import { descriptorFor } from "@/lib/rag/sync/oauth-providers";
import { CONNECTION_PROVIDERS, usesSignIn as modeSignsIn } from "@/schemas/knowledge-sync";
import type { ConnectionProvider, KnowledgeConnectionView } from "@/types/knowledge";
import type { KnowledgeConnectionList } from "@/types/knowledge-sync";
import type { VectorStoreView } from "@/types/rag";
import {
  deleteKnowledgeConnectionAction,
  disconnectKnowledgeConnectionAction,
  listKnowledgeConnectionsAction,
  selectKnowledgeConnectionSiteAction,
  startKnowledgeOAuthAction,
  testKnowledgeConnectionAction,
} from "../_action";
import ConnectionForm from "./connection-form";
import { ConnectionStatusChip, ConnectionSummary, PROVIDER_ICONS } from "./connection-meta";

type View =
  | { kind: "list" }
  | { kind: "gallery" }
  | { kind: "form"; provider: ConnectionProvider; editing: KnowledgeConnectionView | null }
  | { kind: "delete"; connection: KnowledgeConnectionView }
  | { kind: "disconnect"; connection: KnowledgeConnectionView };

const EXPIRY_WARNING_MS = 14 * 24 * 60 * 60_000;

export function usesSignIn(connection: Pick<KnowledgeConnectionView, "authMode">): boolean {
  return modeSignsIn(connection.authMode);
}

function sameScopes(left: string[], right: string[]): boolean {
  return left.length === right.length && left.every((scope) => right.includes(scope));
}

export function ReauthNotice({ connection }: { connection: KnowledgeConnectionView }) {
  const t = useTranslations("KnowledgeSync");
  const name = connection.grant?.byName ?? "";
  return <p className="text-xs break-words text-warning">{t("connections.reauth", { named: name ? "yes" : "no", name })}</p>;
}

function GrantDetails({ connection }: { connection: KnowledgeConnectionView }) {
  const t = useTranslations("KnowledgeSync");
  const format = useFormatter();
  const now = useClock(60_000);
  const grant = connection.grant;
  if (!grant) return null;
  const shown = grant.scopes.length ? grant.scopes : grant.requested;
  const expires = grant.expiresAt ? new Date(grant.expiresAt) : null;
  const left = expires ? expires.getTime() - now.getTime() : Infinity;
  const state = left <= 0 ? "past" : left < EXPIRY_WARNING_MS ? "soon" : "valid";
  const configured = Array.isArray(connection.config.scopes)
    ? connection.config.scopes.filter((scope): scope is string => typeof scope === "string")
    : [];
  const scopesChanged =
    configured.length > 0 &&
    grant.requested.length > 0 &&
    !sameScopes(
      configured,
      grant.requested.filter((scope) => scope !== "offline_access"),
    );
  return (
    <div className="space-y-1">
      {grant.at ? (
        <p className="text-xs break-words text-muted">
          {t("connections.signedInBy", {
            named: grant.byName ? "yes" : "no",
            name: grant.byName,
            when: format.relativeTime(new Date(grant.at)),
          })}
        </p>
      ) : null}
      {shown.length ? (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-xs text-muted">{t("connections.scopes", { reported: grant.scopes.length ? "yes" : "no" })}</span>
          {shown.map((scope) => (
            <Chip key={scope} size="sm" variant="soft">
              <span className="font-mono break-all">{scope}</span>
            </Chip>
          ))}
        </div>
      ) : null}
      {expires ? (
        <p className={state === "past" ? "text-xs text-danger" : state === "soon" ? "text-xs text-warning" : "text-xs text-muted"}>
          {t("connections.expiry", { state, date: format.dateTime(expires, { dateStyle: "medium", timeStyle: "short" }) })}
        </p>
      ) : null}
      {scopesChanged ? <p className="text-xs text-warning">{t("connections.scopesChanged")}</p> : null}
    </div>
  );
}

function SitePicker({ connection, onChange }: { connection: KnowledgeConnectionView; onChange: (connection: KnowledgeConnectionView) => void }) {
  const t = useTranslations("KnowledgeSync");
  const showError = useErrorToast();
  const [siteId, setSiteId] = useState(connection.sites[0]?.id ?? "");
  const [pending, start] = useTransition();

  function choose() {
    start(async () => {
      const result = await selectKnowledgeConnectionSiteAction({ id: connection.id, siteId });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      toast(t("connections.siteSaved"), { variant: "success" });
      onChange(result.connection);
    });
  }

  return (
    <Alert status="accent">
      <Alert.Indicator />
      <Alert.Content className="min-w-0 gap-3">
        <div>
          <Alert.Title>{t("connections.site")}</Alert.Title>
          <Alert.Description>{t("connections.siteHint")}</Alert.Description>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Select className="min-w-0 flex-1" selectedKey={siteId} onSelectionChange={(key) => setSiteId(String(key))} isDisabled={pending}>
            <Label>{t("connections.site")}</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox aria-label={t("connections.site")}>
                {connection.sites.map((site) => (
                  <ListBox.Item key={site.id} id={site.id} textValue={site.name}>
                    <span className="min-w-0 break-words">
                      {site.name} <span className="text-muted">{site.url.replace(/^https:\/\//, "")}</span>
                    </span>
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
          <Button size="sm" onPress={choose} isPending={pending} isDisabled={!siteId}>
            {({ isPending }) => (
              <>
                {isPending ? <Spinner color="current" size="sm" /> : <Check size={14} aria-hidden />}
                {t("connections.siteUse")}
              </>
            )}
          </Button>
        </div>
      </Alert.Content>
    </Alert>
  );
}

export function ProviderGallery({ onPick }: { onPick: (provider: ConnectionProvider) => void }) {
  const t = useTranslations("KnowledgeSync");
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {CONNECTION_PROVIDERS.map((provider) => (
        <Card key={provider} variant="secondary" className="flex-row items-center">
          <IconTile icon={PROVIDER_ICONS[provider]} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-foreground">{t("providers.name", { provider })}</p>
            <p className="text-xs text-muted">{t("providers.hint", { provider })}</p>
          </div>
          <Button size="sm" variant="secondary" onPress={() => onPick(provider)} aria-label={t("connections.choose", { provider })}>
            {t("connections.pick")}
          </Button>
        </Card>
      ))}
    </div>
  );
}

export function useSignIn(storeId: string) {
  const showError = useErrorToast();
  const [pending, start] = useTransition();
  const signIn = (id: string) =>
    start(async () => {
      const result = await startKnowledgeOAuthAction({ id, storeId });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      window.location.assign(result.url);
    });
  return { signIn, pending };
}

function ConnectionCard({
  storeId,
  connection,
  onChange,
  onEdit,
  onDelete,
  onDisconnect,
}: {
  storeId: string;
  connection: KnowledgeConnectionView;
  onChange: (connection: KnowledgeConnectionView) => void;
  onEdit: () => void;
  onDelete: () => void;
  onDisconnect: () => void;
}) {
  const t = useTranslations("KnowledgeSync");
  const tError = useTranslations("Error");
  const format = useFormatter();
  const showError = useErrorToast();
  const [testing, startTest] = useTransition();
  const { signIn, pending: signingIn } = useSignIn(storeId);
  const oauth = usesSignIn(connection);

  function test() {
    startTest(async () => {
      const result = await testKnowledgeConnectionAction(connection.id);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      onChange(result.connection);
      if (result.check) toast(t("connections.tested"), { variant: "success" });
      else showError(result.connection.lastError || "CONNECTION_UNREACHABLE");
    });
  }

  return (
    <Card variant="secondary">
      <div className="flex flex-wrap items-start gap-3">
        <IconTile
          icon={PROVIDER_ICONS[connection.provider]}
          tone={connection.status === "error" ? "danger" : connection.status === "needs_auth" ? "warning" : "accent"}
        />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-medium break-words text-foreground">{connection.name}</p>
            <ConnectionStatusChip status={connection.status} />
          </div>
          <p className="text-xs break-words text-muted">
            <ConnectionSummary connection={connection} />
          </p>
          <p className="text-xs text-muted">
            {connection.checkedAt
              ? t("connections.checked", { when: format.relativeTime(new Date(connection.checkedAt)) })
              : t("connections.never")}
          </p>
          {connection.status === "error" && connection.lastError ? (
            <p className="text-xs break-words text-danger">{tError("code", { code: connection.lastError })}</p>
          ) : null}
          {oauth && connection.status === "needs_auth" && connection.grant ? <ReauthNotice connection={connection} /> : null}
          <GrantDetails connection={connection} />
        </div>
      </div>
      {connection.sites.length ? <SitePicker connection={connection} onChange={onChange} /> : null}
      <div className="flex flex-wrap gap-2">
        {oauth ? (
          <Button
            size="sm"
            variant={connection.status === "needs_auth" ? "primary" : "secondary"}
            onPress={() => signIn(connection.id)}
            isPending={signingIn}
          >
            {({ isPending }) => (
              <>
                {isPending ? <Spinner color="current" size="sm" /> : <Link2 size={14} aria-hidden />}
                {connection.status === "needs_auth" ? t("connections.connect") : t("connections.reconnect")}
              </>
            )}
          </Button>
        ) : null}
        <Button size="sm" variant="secondary" onPress={test} isPending={testing} isDisabled={oauth && connection.status === "needs_auth"}>
          {({ isPending }) => (
            <>
              {isPending ? <Spinner color="current" size="sm" /> : <Zap size={14} aria-hidden />}
              {t("connections.test")}
            </>
          )}
        </Button>
        {oauth && connection.grant ? (
          <Button size="sm" variant="ghost" onPress={onDisconnect}>
            <Unlink size={14} aria-hidden />
            {t("connections.disconnect")}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onPress={onEdit}>
          <Pencil size={14} aria-hidden />
          {t("connections.edit")}
        </Button>
        <Button size="sm" variant="danger-soft" onPress={onDelete}>
          <Trash2 size={14} aria-hidden />
          {t("connections.delete")}
        </Button>
      </div>
    </Card>
  );
}

function DeleteConfirm({
  connection,
  onDeleted,
  onCancel,
}: {
  connection: KnowledgeConnectionView;
  onDeleted: (id: string) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("KnowledgeSync");
  const showError = useErrorToast();
  const [pending, start] = useTransition();
  const inUse = connection.sources > 0;

  function remove() {
    start(async () => {
      const result = await deleteKnowledgeConnectionAction(connection.id);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      toast(t("connections.deleted"), { variant: "success" });
      onDeleted(result.id);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert status={inUse ? "warning" : "danger"}>
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>{t("connections.deleteTitle", { name: connection.name })}</Alert.Title>
          <Alert.Description>{t("connections.deleteHint", { sources: connection.sources })}</Alert.Description>
        </Alert.Content>
      </Alert>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="tertiary" onPress={onCancel} isDisabled={pending}>
          {t("back")}
        </Button>
        <Button variant="danger" onPress={remove} isPending={pending} isDisabled={inUse}>
          {({ isPending }) => (
            <>
              {isPending ? <Spinner color="current" size="sm" /> : <Trash2 size={16} aria-hidden />}
              {t("connections.deleteConfirm")}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

function DisconnectConfirm({
  connection,
  onDone,
  onCancel,
}: {
  connection: KnowledgeConnectionView;
  onDone: (connection: KnowledgeConnectionView) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("KnowledgeSync");
  const showError = useErrorToast();
  const [pending, start] = useTransition();
  const revocable = Boolean(descriptorFor(connection.provider, connection.config)?.revocation);

  function disconnect() {
    start(async () => {
      const result = await disconnectKnowledgeConnectionAction(connection.id);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      toast(t("connections.disconnected", { revocation: result.revocation }), {
        variant: result.revocation === "failed" ? "warning" : "success",
      });
      onDone(result.connection);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>{t("connections.disconnectTitle", { name: connection.name })}</Alert.Title>
          <Alert.Description>{t("connections.disconnectHint", { revocable: revocable ? "yes" : "no" })}</Alert.Description>
        </Alert.Content>
      </Alert>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="tertiary" onPress={onCancel} isDisabled={pending}>
          {t("back")}
        </Button>
        <Button variant="danger" onPress={disconnect} isPending={pending}>
          {({ isPending }) => (
            <>
              {isPending ? <Spinner color="current" size="sm" /> : <Unlink size={16} aria-hidden />}
              {t("connections.disconnectConfirm")}
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

function ConnectionsBody({ storeId }: { storeId: string }) {
  const t = useTranslations("KnowledgeSync");
  const load = useActionData(() => listKnowledgeConnectionsAction(storeId));
  const { data, setData } = load;
  const [view, setView] = useState<View>({ kind: "list" });

  if (load.error && !data) return <LoadError state={load} />;
  if (!data) return <SectionLoading />;

  const upsert = (connection: KnowledgeConnectionView) =>
    setData((current: KnowledgeConnectionList) => {
      const exists = current.connections.some((item) => item.id === connection.id);
      return {
        ...current,
        connections: exists
          ? current.connections.map((item) => (item.id === connection.id ? connection : item))
          : [connection, ...current.connections],
      };
    });

  if (view.kind === "gallery") {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">{t("connections.chooseProvider")}</p>
        <ProviderGallery onPick={(provider) => setView({ kind: "form", provider, editing: null })} />
        <div className="flex justify-end">
          <Button variant="tertiary" onPress={() => setView({ kind: "list" })}>
            {t("back")}
          </Button>
        </div>
      </div>
    );
  }
  if (view.kind === "form") {
    return (
      <ConnectionForm
        storeId={storeId}
        provider={view.provider}
        editing={view.editing}
        meta={data}
        onCancel={() => setView({ kind: view.editing ? "list" : "gallery" })}
        onSaved={(connection) => {
          upsert(connection);
          setView({ kind: "list" });
        }}
      />
    );
  }
  if (view.kind === "delete") {
    return (
      <DeleteConfirm
        connection={view.connection}
        onCancel={() => setView({ kind: "list" })}
        onDeleted={(id) => {
          setData((current: KnowledgeConnectionList) => ({ ...current, connections: current.connections.filter((item) => item.id !== id) }));
          setView({ kind: "list" });
        }}
      />
    );
  }
  if (view.kind === "disconnect") {
    return (
      <DisconnectConfirm
        connection={view.connection}
        onCancel={() => setView({ kind: "list" })}
        onDone={(connection) => {
          upsert(connection);
          setView({ kind: "list" });
        }}
      />
    );
  }
  if (!data.connections.length) {
    return (
      <EmptyState
        icon={Cable}
        title={t("connections.empty")}
        description={t("connections.emptyHint")}
        action={
          <Button onPress={() => setView({ kind: "gallery" })}>
            <Plus size={16} aria-hidden />
            {t("connections.add")}
          </Button>
        }
      />
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">{t("connections.count", { count: data.connections.length })}</p>
        <Button size="sm" onPress={() => setView({ kind: "gallery" })}>
          <Plus size={14} aria-hidden />
          {t("connections.add")}
        </Button>
      </div>
      {data.connections.map((connection) => (
        <ConnectionCard
          key={connection.id}
          storeId={storeId}
          connection={connection}
          onChange={upsert}
          onEdit={() => setView({ kind: "form", provider: connection.provider, editing: connection })}
          onDelete={() => setView({ kind: "delete", connection })}
          onDisconnect={() => setView({ kind: "disconnect", connection })}
        />
      ))}
    </div>
  );
}

function ReturnNotice() {
  const t = useTranslations("KnowledgeSync");
  const showError = useErrorToast();
  const outcome = useSearchParam("connection");
  const reason = useSearchParam("reason");

  useEffect(() => {
    if (outcome !== "connected" && outcome !== "failed") return;
    if (outcome === "connected") toast(t("connections.signedIn"), { variant: "success" });
    else showError(reason || "CONNECTION_REJECTED");
    setSearchParams({ connection: null, reason: null, connectionId: null });
  }, [outcome, reason, t, showError]);

  return null;
}

export default function ConnectionsDialog({
  store,
  isOpen,
  onOpenChange,
}: {
  store: Pick<VectorStoreView, "id" | "orgName">;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("KnowledgeSync");

  return (
    <>
      <ReturnNotice />
      <Modal.Backdrop variant="blur" isOpen={isOpen} onOpenChange={onOpenChange}>
        <Modal.Container>
          <Modal.Dialog className="max-w-3xl">
            {({ close }) => (
              <>
                <Modal.Header className="flex-row items-start gap-3">
                  <IconTile icon={Cable} />
                  <div className="min-w-0 flex-1">
                    <Modal.Heading>{t("connections.title")}</Modal.Heading>
                    <p className="text-sm text-muted">
                      {t("connections.description", { scoped: store.orgName ? "true" : "false", company: store.orgName })}
                    </p>
                  </div>
                </Modal.Header>
                <Modal.Body>{isOpen ? <ConnectionsBody storeId={store.id} /> : null}</Modal.Body>
                <Modal.Footer>
                  <Button variant="tertiary" onPress={close}>
                    {t("close")}
                  </Button>
                </Modal.Footer>
              </>
            )}
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
