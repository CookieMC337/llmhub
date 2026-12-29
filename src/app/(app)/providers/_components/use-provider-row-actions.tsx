"use client";

import { useState } from "react";
import { toast, useOverlayState } from "@heroui/react";
import { useFormatter, useTranslations } from "next-intl";
import ConfirmDialog from "@/components/console/confirm-dialog";
import type { ProviderPresetUsage, ProviderView } from "@/types/providers";
import { deleteProviderAction } from "../_action";
import { useProviderMutation } from "./use-provider-mutation";
import { useRemovalModels } from "./use-removal-models";

export function useProviderRowActions({
  presets,
  onReplace,
  onRemove,
}: {
  presets: ProviderPresetUsage | null;
  onReplace: (provider: ProviderView) => void;
  onRemove: (id: string) => void;
}) {
  const t = useTranslations("Providers");
  const tCommon = useTranslations("Common");
  const tBulk = useTranslations("ModelBulk");
  const format = useFormatter();
  const mutation = useProviderMutation();
  const [target, setTarget] = useState<ProviderView | null>(null);
  const confirmState = useOverlayState();
  const removal = useRemovalModels();

  function setEnabled(row: ProviderView, enabled: boolean) {
    mutation.setEnabled(row.id, enabled, onReplace);
  }

  function askDisconnect(row: ProviderView) {
    setTarget(row);
    void removal.load(row.id);
    confirmState.open();
  }

  function disconnect() {
    if (!target) return;
    mutation.run(
      target.id,
      () => deleteProviderAction(target.id, { models: removal.models }),
      ({ id, emptyGroups, deletedGroups }) => {
        onRemove(id);
        toast(deletedGroups.length ? tBulk("provider.deletedToast", { count: deletedGroups.length }) : t("toasts.saved", { mode: "deleted" }), {
          variant: "success",
          description: emptyGroups.length ? tBulk("provider.leftToast", { count: emptyGroups.length }) : undefined,
        });
      },
    );
  }

  const presetNames = target ? (presets?.[target.id] ?? []) : [];
  const description = !target
    ? ""
    : presetNames.length
      ? `${t("deleteConfirm")} ${t("presets.disconnect", { count: presetNames.length, names: format.list(presetNames) })}`
      : t("deleteConfirm");

  const dialogs = target ? (
    <ConfirmDialog
      state={confirmState}
      title={t("menu.disconnectTitle", { name: target.name })}
      description={description}
      confirmLabel={t("menu.disconnect")}
      cancelLabel={tCommon("cancel")}
      onConfirm={disconnect}
      body={removal.body()}
    />
  ) : null;

  return { isPending: mutation.isPending, setEnabled, askDisconnect, dialogs };
}
