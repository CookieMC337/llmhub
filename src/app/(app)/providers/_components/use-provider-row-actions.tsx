"use client";

import { useState } from "react";
import { toast, useOverlayState } from "@heroui/react";
import { useFormatter, useTranslations } from "next-intl";
import ConfirmDialog from "@/components/console/confirm-dialog";
import type { ProviderPresetUsage, ProviderView } from "@/types/providers";
import { deleteProviderAction } from "../_action";
import { useProviderMutation } from "./use-provider-mutation";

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
  const format = useFormatter();
  const mutation = useProviderMutation();
  const [target, setTarget] = useState<ProviderView | null>(null);
  const confirmState = useOverlayState();

  function setEnabled(row: ProviderView, enabled: boolean) {
    mutation.setEnabled(row.id, enabled, onReplace);
  }

  function askDisconnect(row: ProviderView) {
    setTarget(row);
    confirmState.open();
  }

  function disconnect() {
    if (!target) return;
    mutation.run(
      target.id,
      () => deleteProviderAction(target.id),
      ({ id }) => {
        onRemove(id);
        toast(t("toasts.saved", { mode: "deleted" }), { variant: "success" });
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
    />
  ) : null;

  return { isPending: mutation.isPending, setEnabled, askDisconnect, dialogs };
}
