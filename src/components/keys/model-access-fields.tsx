import { Alert, Card, Chip } from "@heroui/react";
import { Boxes, ListChecks } from "lucide-react";
import { useTranslations } from "next-intl";
import MultiPicker from "@/components/console/multi-picker";
import { Link } from "@/i18n/routing";
import { accessSummary } from "@/lib/keys/draft";
import type { KeyDraft, KeyOptions } from "@/types/keys";
import KeyChoiceCards from "./key-choice-cards";
import type { KeyOptionProps } from "./key-field-props";

const ACCESS_MODES = [
  { id: "all", icon: Boxes },
  { id: "some", icon: ListChecks },
] as const;

const SUMMARY_LIMIT = 12;

export function AccessSummaryCard({
  draft,
  options,
}: {
  draft: Pick<KeyDraft, "restricted" | "models" | "templateIds">;
  options: Pick<KeyOptions, "templates" | "models">;
}) {
  const t = useTranslations("Keys");
  const summary = accessSummary(draft, options.templates);

  if (draft.restricted && !draft.models.length && !draft.templateIds.length) {
    return (
      <Card variant="secondary">
        <Card.Content>
          <p className="text-sm text-muted">{t("accessSummary.pick")}</p>
        </Card.Content>
      </Card>
    );
  }

  if (summary.state === "none") {
    return (
      <Alert status="warning">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{t("access", { state: "none", count: 0 })}</Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }

  const shown = summary.models.slice(0, SUMMARY_LIMIT);
  return (
    <Card variant="secondary">
      <Card.Content className="space-y-2">
        <p className="text-sm text-foreground">
          {summary.state === "all"
            ? t("accessSummary.all", { count: options.models.length })
            : t("accessSummary.some", { count: summary.models.length })}
        </p>
        {shown.length ? (
          <div className="flex flex-wrap gap-1">
            {shown.map((model) => (
              <Chip key={model} size="sm" variant="soft">
                <span className="break-all">{model}</span>
              </Chip>
            ))}
            {summary.models.length > shown.length ? (
              <Chip size="sm" variant="soft">
                {t("accessSummary.more", { count: summary.models.length - shown.length })}
              </Chip>
            ) : null}
          </div>
        ) : null}
      </Card.Content>
    </Card>
  );
}

export function ModelAccessFields({ draft, options, isDisabled, onChange }: KeyOptionProps) {
  const t = useTranslations("Keys");
  const tTemplates = useTranslations("ModelTemplates");
  const mode = draft.restricted ? "some" : "all";

  return (
    <div className="space-y-4">
      <KeyChoiceCards
        label={t("fields.access")}
        options={ACCESS_MODES}
        value={mode}
        title={(id) => t("accessMode.title", { mode: id })}
        hint={(id) => t("accessMode.hint", { mode: id })}
        isDisabled={isDisabled}
        onChange={(next) => onChange({ restricted: next === "some" })}
      />
      {draft.restricted ? (
        <div className="space-y-4">
          <MultiPicker
            label={t("fields.templates")}
            description={
              options.canTemplates
                ? t.rich("fields.templatesHint", {
                    link: (chunks) => (
                      <Link href="/models?tab=presets" className="text-accent">
                        {chunks}
                      </Link>
                    ),
                  })
                : t("fields.templatesNote")
            }
            placeholder={t("fields.templatesPlaceholder")}
            searchLabel={t("fields.search")}
            emptyLabel={t("fields.noResults")}
            items={options.templates.map((template) => ({
              id: template.id,
              label: template.name,
              detail: [template.description, tTemplates("matchCount", { count: template.matches.length })].filter(Boolean).join(" · "),
            }))}
            selected={draft.templateIds}
            onChange={(templateIds) => onChange({ templateIds })}
            isDisabled={isDisabled}
          />
          <MultiPicker
            label={t("fields.models")}
            description={t("fields.modelsHint")}
            placeholder={t("fields.modelsPlaceholder")}
            searchLabel={t("fields.search")}
            emptyLabel={t("fields.noResults")}
            items={options.models.map((alias) => ({ id: alias, label: alias }))}
            selected={draft.models}
            onChange={(models) => onChange({ models })}
            isDisabled={isDisabled}
          />
        </div>
      ) : null}
      <AccessSummaryCard draft={draft} options={options} />
    </div>
  );
}
