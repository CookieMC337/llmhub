"use client";

import { Alert, CloseButton } from "@heroui/react";
import { useTranslations } from "next-intl";
import { useShortNames } from "@/components/models/use-short-names";
import type { BulkFailure } from "@/types/models";
import type { BulkAction } from "./model-selection";

export default function BulkReport({ action, failed, onDismiss }: { action: BulkAction; failed: BulkFailure[]; onDismiss: () => void }) {
  const t = useTranslations("ModelBulk.result");
  const tError = useTranslations("Error");
  const short = useShortNames();
  const codes = [...new Set(failed.map((failure) => failure.code))];

  return (
    <Alert status="warning" role="alert">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t("failedTitle", { action, count: failed.length })}</Alert.Title>
        <Alert.Description>
          <ul className="space-y-1">
            {codes.map((code) => (
              <li key={code} className="break-words">
                <span className="font-mono">{short(failed.filter((failure) => failure.code === code).map((failure) => failure.alias))}</span>
                {": "}
                {code === "NOT_FOUND" ? t("gone") : tError("code", { code })}
              </li>
            ))}
          </ul>
        </Alert.Description>
      </Alert.Content>
      <CloseButton aria-label={t("dismiss")} onPress={onDismiss} />
    </Alert>
  );
}
