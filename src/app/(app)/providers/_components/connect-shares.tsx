import { useState } from "react";
import { Button, toast, useOverlayState } from "@heroui/react";
import { Pause, Pencil, Play, Plus, RotateCcwKey, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import ConfirmDialog from "@/components/console/confirm-dialog";
import RowMenu from "@/components/providers/row-menu";
import { StepUpDialog } from "@/components/security/step-up-dialog";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import type { ConnectPage, ConnectShareCreated, ConnectShareView } from "@/types/connect";
import { deleteConnectShareAction, renewConnectShareTokenAction, updateConnectShareAction } from "../_action";
import ConnectCard from "./connect-card";
import ConnectInviteDialog from "./connect-invite-dialog";
import ConnectSection from "./connect-section";
import ConnectShareDialog from "./connect-share-dialog";
import { upsertConnection } from "./connect-view";
import { useProviderMutation } from "./use-provider-mutation";

type ShareAction = "edit" | "toggle" | "invite" | "delete";

type ShareProps = Pick<ConnectPage, "shares" | "shareable" | "canManage" | "usageDays" | "gatewayLogs" | "platformPii"> & {
  onChange: (update: (shares: ConnectShareView[]) => ConnectShareView[]) => void;
};

export default function ConnectShares({ shares, shareable, canManage, usageDays, gatewayLogs, platformPii, onChange }: ShareProps) {
  const t = useTranslations("HubConnect");
  const tCommon = useTranslations("Common");
  const mutation = useProviderMutation();
  const [target, setTarget] = useState<ConnectShareView | null>(null);
  const [invite, setInvite] = useState<{ invite: string; label: string } | null>(null);
  const [dialogKey, setDialogKey] = useState(0);
  const shareDialog = useOverlayState();
  const inviteState = useOverlayState({
    onOpenChange(open) {
      if (!open) setInvite(null);
    },
  });
  const renewState = useOverlayState();
  const deleteState = useOverlayState();

  function saveShare(share: ConnectShareView) {
    onChange((current) => upsertConnection(current, share));
  }

  function reveal(result: ConnectShareCreated) {
    saveShare(result.share);
    setInvite({ invite: result.invite, label: result.share.label });
    inviteState.open();
  }

  function openShare(share: ConnectShareView | null) {
    setTarget(share);
    setDialogKey((key) => key + 1);
    shareDialog.open();
  }

  function toggle(share: ConnectShareView) {
    mutation.run(
      share.id,
      () =>
        updateConnectShareAction({
          id: share.id,
          label: share.label,
          accountIds: share.accounts.map((account) => account.providerId),
          usageCeiling: share.usageCeiling,
          enabled: !share.enabled,
        }),
      (updated) => {
        saveShare(updated);
        toast(t("shares.toggled", { enabled: String(updated.enabled), label: updated.label }), { variant: "success" });
      },
    );
  }

  function remove() {
    if (!target) return;
    mutation.run(
      target.id,
      () => deleteConnectShareAction(target.id),
      ({ id }) => {
        onChange((current) => current.filter((share) => share.id !== id));
        toast(t("shares.deleted", { label: target.label }), { variant: "success" });
      },
    );
  }

  async function renewWithCode(code: string): Promise<string | null> {
    if (!target) return null;
    const result = await settleAction(() => renewConnectShareTokenAction({ id: target.id, code }));
    if (isActionFail(result)) return result.error;
    reveal(result);
    return null;
  }

  function onAction(share: ConnectShareView, action: ShareAction) {
    if (action === "edit") return openShare(share);
    if (action === "toggle") return toggle(share);
    setTarget(share);
    if (action === "invite") renewState.open();
    else deleteState.open();
  }

  const empty = shares.length === 0;
  return (
    <>
      <ConnectSection
        side="shares"
        emptyHint={t("shares.emptyHint", { accounts: shareable.length })}
        actions={
          canManage && (!empty || shareable.length > 0) ? (
            <Button size={empty ? "md" : "sm"} isDisabled={shareable.length === 0} onPress={() => openShare(null)}>
              <Plus size={empty ? 16 : 14} aria-hidden />
              {t("shares.create")}
            </Button>
          ) : null
        }
      >
        {shares.map((share) => (
          <ConnectCard
            key={share.id}
            connection={share}
            usageDays={usageDays}
            menu={
              canManage ? (
                <RowMenu<ShareAction>
                  label={t("actionsFor", { label: share.label })}
                  items={[
                    { id: "edit", label: tCommon("edit"), icon: Pencil },
                    share.enabled
                      ? { id: "toggle", label: t("shares.pause"), icon: Pause }
                      : { id: "toggle", label: t("shares.resume"), icon: Play },
                    { id: "invite", label: t("shares.newInvite"), icon: RotateCcwKey },
                    { id: "delete", label: t("shares.delete"), icon: Trash2, danger: true },
                  ]}
                  pending={mutation.isPending(share.id)}
                  onAction={(action) => onAction(share, action)}
                />
              ) : null
            }
          />
        ))}
      </ConnectSection>
      {canManage ? (
        <>
          <ConnectShareDialog
            key={dialogKey}
            state={shareDialog}
            editing={target}
            accounts={shareable}
            gatewayLogs={gatewayLogs}
            platformPii={platformPii}
            onCreated={reveal}
            onSaved={saveShare}
          />
          <ConnectInviteDialog state={inviteState} invite={invite?.invite ?? null} label={invite?.label ?? ""} />
          <StepUpDialog
            state={renewState}
            title={t("shares.renewTitle")}
            description={t("shares.renewDescription", { label: target?.label ?? "" })}
            confirmLabel={t("shares.newInvite")}
            onConfirm={renewWithCode}
          />
          <ConfirmDialog
            state={deleteState}
            title={t("shares.deleteTitle", { label: target?.label ?? "" })}
            description={t("shares.deleteDescription")}
            confirmLabel={t("shares.delete")}
            cancelLabel={tCommon("cancel")}
            pending={target !== null && mutation.isPending(target.id)}
            onConfirm={remove}
          />
        </>
      ) : null}
    </>
  );
}
