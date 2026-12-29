"use client";

import { Alert, Spinner } from "@heroui/react";
import { useTranslations } from "next-intl";
import type { ModelReferences as References } from "@/types/models";
import { useShortNames } from "./use-short-names";

export default function ModelReferences({ references, failed = false }: { references: References | null; failed?: boolean }) {
  const t = useTranslations("ModelBulk.references");
  const tProviders = useTranslations("Providers");
  const short = useShortNames();

  if (failed) {
    return (
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{t("failed")}</Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }
  if (!references) {
    return (
      <p role="status" className="flex items-center gap-2 text-sm text-muted">
        <Spinner size="sm" color="current" />
        {t("checking")}
      </p>
    );
  }

  const { presets, features, kickoffs, fallbacks, keys, knowledgeBases } = references;
  const lines = [
    presets.length ? t("presets", { count: presets.length, names: short(presets) }) : null,
    features.length ? t("features", { names: short(features.map((feature) => t("feature", { feature }))) }) : null,
    kickoffs.length ? t("kickoffs", { names: short(kickoffs.map((kind) => tProviders("kindShort", { kind }))) }) : null,
    fallbacks.length ? t("fallbacks", { count: fallbacks.length, names: short(fallbacks) }) : null,
    keys ? t("keys", { count: keys }) : null,
    knowledgeBases ? t("knowledgeBases", { count: knowledgeBases }) : null,
  ].filter((line) => line !== null);

  if (!lines.length) return <p className="text-sm text-muted">{t("none")}</p>;
  return (
    <Alert status="warning">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t("title")}</Alert.Title>
        <Alert.Description>
          <ul className="list-disc space-y-1 pl-4 break-words">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p className="mt-2">{t("hint")}</p>
        </Alert.Description>
      </Alert.Content>
    </Alert>
  );
}
