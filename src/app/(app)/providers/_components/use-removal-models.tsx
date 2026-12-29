"use client";

import { useRef, useState } from "react";
import { Checkbox, Description, Spinner } from "@heroui/react";
import { useTranslations } from "next-intl";
import ModelReferences from "@/components/models/model-references";
import { useShortNames } from "@/components/models/use-short-names";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import type { ProviderRemovalPreview } from "@/types/providers";
import { loadProviderRemovalAction } from "../_action";

export function useRemovalModels() {
  const t = useTranslations("ModelBulk");
  const short = useShortNames();
  const request = useRef(0);
  const [preview, setPreview] = useState<ProviderRemovalPreview | null>(null);
  const [failed, setFailed] = useState(false);
  const [withModels, setWithModels] = useState(false);

  async function load(id: string) {
    const ticket = ++request.current;
    setPreview(null);
    setFailed(false);
    setWithModels(false);
    const result = await settleAction(() => loadProviderRemovalAction(id));
    if (ticket !== request.current) return;
    if (isActionFail(result)) setFailed(true);
    else setPreview(result);
  }

  function body() {
    if (failed) return <p className="text-sm text-warning">{t("provider.failed")}</p>;
    if (!preview) {
      return (
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <Spinner size="sm" color="current" />
          {t("references.checking")}
        </p>
      );
    }
    const { removedGroups, emptyGroups, canDeleteModels, references } = preview;
    if (!removedGroups.length && !emptyGroups.length) return null;
    return (
      <>
        {removedGroups.length ? (
          <p className="text-sm break-words text-muted">{t("provider.removed", { count: removedGroups.length, names: short(removedGroups) })}</p>
        ) : null}
        {emptyGroups.length && !canDeleteModels ? (
          <p className="text-sm break-words text-muted">{t("provider.left", { count: emptyGroups.length, names: short(emptyGroups) })}</p>
        ) : null}
        {emptyGroups.length && canDeleteModels ? (
          <Checkbox isSelected={withModels} onChange={setWithModels}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <span className="text-sm">{t("provider.delete", { count: emptyGroups.length })}</span>
            </Checkbox.Content>
            <Description className="font-mono break-words">{short(emptyGroups)}</Description>
          </Checkbox>
        ) : null}
        {withModels ? <ModelReferences references={references} /> : null}
      </>
    );
  }

  return { load, body, models: withModels && preview ? preview.emptyGroups : [] };
}
