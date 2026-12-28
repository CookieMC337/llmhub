"use client";

import { useState, useTransition } from "react";
import { Button, Card, Spinner, toast, type useOverlayState } from "@heroui/react";
import { KeyRound, LogIn, LogOut, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import FormDialog from "@/components/console/form-dialog";
import { useErrorToast } from "@/components/console/use-error-toast";
import InstanceAuthFields, { instanceAuthReady, type InstanceAuth } from "@/components/mcp/instance-auth-fields";
import { instanceOAuthOffered } from "@/components/mcp/instance-view";
import { isActionFail } from "@/lib/http/action-result";
import { MCP_STATIC_AUTH_TYPES } from "@/schemas/mcp";
import type { McpInstanceView, McpServerView, McpStaticAuthType } from "@/types/mcp";
import {
  deletePersonalMcpCredentialAction,
  disconnectPersonalMcpOAuthAction,
  savePersonalMcpCredentialAction,
  startPersonalMcpOAuthAction,
} from "../../_action";

function staticAuth(value: string | undefined): McpStaticAuthType {
  return MCP_STATIC_AUTH_TYPES.find((type) => type === value) ?? "bearer";
}

export default function InstancePersonalDialog({
  state,
  server,
  instance,
  onChanged,
}: {
  state: ReturnType<typeof useOverlayState>;
  server: McpServerView;
  instance: McpInstanceView;
  onChanged: () => void;
}) {
  const t = useTranslations("Mcp");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const showError = useErrorToast();
  const oauth = instanceOAuthOffered(server);
  const mine = instance.myCredential;
  const [auth, setAuth] = useState<InstanceAuth>({
    authType: staticAuth(mine && mine.authType !== "oauth" ? mine.authType : server.authType),
    authHeader: mine?.authHeader ?? "",
    secret: "",
  });
  const [saving, startSave] = useTransition();
  const [removing, startRemove] = useTransition();
  const keepsSecret = Boolean(mine?.hasSecret && mine.authType === auth.authType);
  const ready = oauth || instanceAuthReady(auth, server, keepsSecret, true);
  const login = mine?.oauth ?? null;
  const target = { serverId: server.id, instanceId: instance.id };
  const busy = saving || removing;
  const when = login?.connectedAt ? format.dateTime(new Date(login.connectedAt), { dateStyle: "medium", timeStyle: "short" }) : "";

  function submit(close: () => void) {
    startSave(async () => {
      if (oauth) {
        const started = await startPersonalMcpOAuthAction(target);
        if (isActionFail(started)) {
          showError(started.error);
          return;
        }
        window.location.assign(started.url);
        return;
      }
      const saved = await savePersonalMcpCredentialAction({
        ...target,
        enabled: true,
        authType: auth.authType,
        authHeader: auth.authHeader.trim(),
        secret: auth.secret,
        clearSecret: false,
      });
      if (isActionFail(saved)) {
        showError(saved.error);
        return;
      }
      onChanged();
      toast(t("personal.saved"), { variant: "success" });
      if (saved.test && !saved.test.connected) toast.danger(t("errors.code", { code: saved.test.error }));
      close();
    });
  }

  function remove() {
    startRemove(async () => {
      const done = oauth ? await disconnectPersonalMcpOAuthAction(target) : await deletePersonalMcpCredentialAction(target);
      if (isActionFail(done)) {
        showError(done.error);
        return;
      }
      onChanged();
      toast(oauth ? t("oauth.signedOut") : t("personal.removed"), { variant: "success" });
      state.close();
    });
  }

  return (
    <FormDialog
      state={state}
      size="md"
      icon={KeyRound}
      title={t("instances.personal.title", { name: instance.name })}
      description={t("instances.personal.description", { auth: oauth ? "oauth" : "static" })}
      submitLabel={oauth ? t("oauth.signIn", { again: login?.needsScope ? "more" : login ? "true" : "false" }) : tCommon("save")}
      submitIcon={oauth ? <LogIn size={16} aria-hidden /> : undefined}
      pending={saving}
      isSubmitDisabled={!ready || removing || !server.enabled}
      onSubmit={submit}
    >
      {mine ? (
        <Card variant="secondary">
          <Card.Content className="flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium text-foreground">
                {login ? t("instances.personal.signedIn", { state: login.status }) : t("instances.personal.stored", { type: mine.authType })}
              </p>
              {when ? <p className="text-xs text-muted">{t("personal.connectedAt", { when })}</p> : null}
              {mine.lastError ? <p className="text-xs break-words text-danger">{t("errors.code", { code: mine.lastError })}</p> : null}
            </div>
            <Button size="sm" variant="danger-soft" isPending={removing} isDisabled={saving} onPress={remove}>
              {({ isPending }) => (
                <>
                  {isPending ? (
                    <Spinner color="current" size="sm" />
                  ) : oauth ? (
                    <LogOut size={14} aria-hidden />
                  ) : (
                    <Trash2 size={14} aria-hidden />
                  )}
                  {oauth ? t("oauth.signOut") : t("personal.remove")}
                </>
              )}
            </Button>
          </Card.Content>
        </Card>
      ) : null}
      {oauth ? (
        <p className="text-sm text-muted">{t("instances.personal.oauthHint", { name: instance.name })}</p>
      ) : (
        <InstanceAuthFields
          value={auth}
          onChange={(patch) => setAuth((current) => ({ ...current, ...patch }))}
          server={server}
          oauthOffered={false}
          keepsSecret={keepsSecret}
          isDisabled={busy}
        />
      )}
    </FormDialog>
  );
}
