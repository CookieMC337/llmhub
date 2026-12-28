import { useState, useTransition } from "react";
import { Button, Spinner, toast, useOverlayState } from "@heroui/react";
import { Cable, RefreshCw, ShieldCheck, ShieldOff, Unplug } from "lucide-react";
import { useTranslations } from "next-intl";
import ConfirmDialog from "@/components/console/confirm-dialog";
import { useErrorToast } from "@/components/console/use-error-toast";
import RowMenu from "@/components/providers/row-menu";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import type { ConnectLinkView, ConnectPage, ConnectSyncOutcome } from "@/types/connect";
import { deleteConnectLinkAction, setConnectLinkLoggingAction, syncAllConnectLinksAction, syncConnectLinkAction } from "../_action";
import ConnectCard from "./connect-card";
import ConnectJoinDialog from "./connect-join-dialog";
import ConnectSection from "./connect-section";
import { upsertConnection } from "./connect-view";
import { useProviderMutation } from "./use-provider-mutation";

type LinkAction = "sync" | "logging" | "pii" | "disconnect";

type LinkProps = Pick<ConnectPage, "links" | "canManage" | "usageDays"> & {
  onChange: (update: (links: ConnectLinkView[]) => ConnectLinkView[]) => void;
};

export default function ConnectLinks({ links, canManage, usageDays, onChange }: LinkProps) {
  const t = useTranslations("HubConnect");
  const tCommon = useTranslations("Common");
  const showError = useErrorToast();
  const mutation = useProviderMutation();
  const [syncingAll, startSyncAll] = useTransition();
  const [leaving, setLeaving] = useState<ConnectLinkView | null>(null);
  const joinState = useOverlayState();
  const leaveState = useOverlayState();

  function saveLink({ link }: ConnectSyncOutcome) {
    onChange((current) => upsertConnection(current, link));
  }

  function syncAll() {
    startSyncAll(async () => {
      const result = await settleAction(syncAllConnectLinksAction);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      const { synced, total } = result;
      onChange(() => result.links);
      if (synced === total) toast(t("links.syncedAll", { count: total }), { variant: "success" });
      else toast(t("links.syncedSome", { synced, total }), { variant: "warning" });
    });
  }

  function leave() {
    if (!leaving) return;
    mutation.run(
      leaving.id,
      () => deleteConnectLinkAction(leaving.id),
      ({ id }) => {
        onChange((current) => current.filter((link) => link.id !== id));
        toast(t("links.disconnected", { label: leaving.label }), { variant: "success" });
      },
    );
  }

  function onAction(link: ConnectLinkView, action: LinkAction) {
    if (action === "disconnect") {
      setLeaving(link);
      leaveState.open();
      return;
    }
    const { id } = link;
    const update = () => {
      if (action === "sync") return syncConnectLinkAction(id);
      if (action === "logging") return setConnectLinkLoggingAction({ id, requireNoLogging: !link.requireNoLogging });
      return setConnectLinkLoggingAction({ id, requireNoPii: !link.requireNoPii });
    };
    mutation.run(id, update, (result) => {
      saveLink(result);
      if (result.result?.failure) {
        showError(result.result.failure);
        return;
      }
      const { label, requireNoLogging, requireNoPii } = result.link;
      const message =
        action === "sync"
          ? t("links.synced", { label })
          : action === "logging"
            ? t("links.loggingSaved", { only: String(requireNoLogging), label })
            : t("links.piiSaved", { only: String(requireNoPii), label });
      toast(message, { variant: "success" });
    });
  }

  function setMirrorEnabled(linkId: string, providerId: string, enabled: boolean) {
    mutation.setEnabled(providerId, enabled, (provider) => {
      onChange((current) =>
        current.map((link) =>
          link.id !== linkId
            ? link
            : {
                ...link,
                accounts: link.accounts.map((account) =>
                  account.providerId === provider.id ? { ...account, enabled: provider.enabled } : account,
                ),
              },
        ),
      );
    });
  }

  function menu(link: ConnectLinkView) {
    return (
      <RowMenu<LinkAction>
        label={t("actionsFor", { label: link.label })}
        pending={syncingAll || mutation.isPending(link.id) || link.accounts.some((account) => mutation.isPending(account.providerId))}
        onAction={(action) => onAction(link, action)}
        items={[
          { id: "sync", label: t("links.sync"), icon: RefreshCw },
          link.requireNoLogging
            ? { id: "logging", label: t("links.allowLogging"), icon: ShieldOff }
            : { id: "logging", label: t("links.requireNoLogging"), icon: ShieldCheck },
          link.requireNoPii
            ? { id: "pii", label: t("links.allowPii"), icon: ShieldOff }
            : { id: "pii", label: t("links.requireNoPii"), icon: ShieldCheck },
          { id: "disconnect", label: t("links.disconnect"), icon: Unplug, danger: true },
        ]}
      />
    );
  }

  const empty = links.length === 0;
  return (
    <>
      <ConnectSection
        side="links"
        emptyHint={t("links.emptyHint")}
        actions={
          canManage ? (
            <div className="flex flex-wrap items-center gap-2">
              {empty ? null : (
                <Button size="sm" variant="tertiary" isPending={syncingAll} isDisabled={mutation.hasPending} onPress={syncAll}>
                  {({ isPending }) => (
                    <>
                      {isPending ? <Spinner color="current" size="sm" /> : <RefreshCw size={14} aria-hidden />}
                      {t("links.syncAll")}
                    </>
                  )}
                </Button>
              )}
              <Button size={empty ? "md" : "sm"} variant="secondary" isDisabled={syncingAll} onPress={joinState.open}>
                <Cable size={empty ? 16 : 14} aria-hidden />
                {t("links.join")}
              </Button>
            </div>
          ) : null
        }
      >
        {links.map((link) => (
          <ConnectCard
            key={link.id}
            connection={link}
            usageDays={usageDays}
            menu={canManage ? menu(link) : null}
            mirrors={
              canManage
                ? {
                    disabled: syncingAll || mutation.isPending(link.id),
                    isPending: mutation.isPending,
                    onToggle: (id, enabled) => setMirrorEnabled(link.id, id, enabled),
                  }
                : undefined
            }
          />
        ))}
      </ConnectSection>
      {canManage ? (
        <>
          <ConnectJoinDialog key={links.length} state={joinState} onJoined={saveLink} />
          <ConfirmDialog
            state={leaveState}
            title={t("links.disconnectTitle", { label: leaving?.label ?? "" })}
            description={t("links.disconnectDescription", { count: leaving?.accounts.length ?? 0 })}
            confirmLabel={t("links.disconnect")}
            cancelLabel={tCommon("cancel")}
            pending={leaving !== null && mutation.isPending(leaving.id)}
            onConfirm={leave}
          />
        </>
      ) : null}
    </>
  );
}
