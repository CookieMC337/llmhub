"use client";

import type { useOverlayState } from "@heroui/react";
import { useTranslations } from "next-intl";
import ConfirmDialog from "@/components/console/confirm-dialog";
import ModelReferences from "@/components/models/model-references";
import { useShownNames } from "@/components/models/use-short-names";
import { useActionData } from "@/lib/hooks/use-action-data";
import { loadModelReferencesAction } from "../_action";
import type { BulkRow } from "./model-selection";

export default function BulkDeleteDialog({
  state,
  rows,
  onConfirm,
}: {
  state: ReturnType<typeof useOverlayState>;
  rows: BulkRow[];
  onConfirm: () => void;
}) {
  const t = useTranslations("ModelBulk");
  const tCommon = useTranslations("Common");
  const shown = useShownNames();
  const aliases = rows.map((row) => row.alias);
  const references = useActionData(() => loadModelReferencesAction({ aliases }));
  const served = rows.filter((row) => row.routing === "usable").length;

  return (
    <ConfirmDialog
      state={state}
      title={t("confirm.title", { count: rows.length })}
      description={t("confirm.hint", { count: rows.length })}
      confirmLabel={t("confirm.submit", { count: rows.length })}
      cancelLabel={tCommon("cancel")}
      onConfirm={onConfirm}
      body={
        <>
          <ul className="space-y-0.5 font-mono text-sm break-words text-foreground">
            {shown(aliases).map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
          {served ? <p className="text-sm text-warning">{t("confirm.served", { count: served })}</p> : null}
          <ModelReferences references={references.data} failed={references.error !== null} />
        </>
      }
    />
  );
}
