import { Description, Label, NumberField, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { useId } from "react";
import { useTranslations } from "next-intl";
import { formats } from "@/i18n/formats";
import type { KeyFieldProps } from "./key-field-props";

const BUDGET_PERIODS = [
  { id: "none", value: "" },
  { id: "hourly", value: "1h" },
  { id: "5h", value: "5h" },
  { id: "12h", value: "12h" },
  { id: "daily", value: "1d" },
  { id: "weekly", value: "7d" },
  { id: "monthly", value: "30d" },
] as const;

const LIMITS = {
  rpm: { step: 1, formatOptions: formats.number.integer },
  tpm: { step: 1000, formatOptions: formats.number.integer },
  maxRequestCost: { step: 0.01, formatOptions: formats.number.price },
  budget: { formatOptions: formats.number.currency },
};

function LimitField({ field, draft, isDisabled, onChange }: KeyFieldProps & { field: keyof typeof LIMITS }) {
  const t = useTranslations("Keys.fields");
  const amount = draft[field];

  return (
    <NumberField
      fullWidth
      value={amount > 0 ? amount : Number.NaN}
      onChange={(value) => onChange({ [field]: Number.isFinite(value) && value > 0 ? value : 0 })}
      minValue={0}
      {...LIMITS[field]}
      isDisabled={isDisabled}
    >
      <Label>{t(field)}</Label>
      <NumberField.Group>
        <NumberField.Input placeholder={t("unlimited")} />
      </NumberField.Group>
      <Description>{t(`${field}Hint`)}</Description>
    </NumberField>
  );
}

export function RateLimitFields(props: KeyFieldProps) {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 sm:items-start">
        <LimitField field="rpm" {...props} />
        <LimitField field="tpm" {...props} />
      </div>
      <LimitField field="maxRequestCost" {...props} />
    </div>
  );
}

export function BudgetFields(props: KeyFieldProps) {
  const { draft, isDisabled, onChange } = props;
  const tBudgets = useTranslations("Budgets");
  const periodLabel = useId();
  return (
    <div className="space-y-3">
      <LimitField field="budget" {...props} />
      {draft.budget > 0 ? (
        <div className="space-y-2">
          <p id={periodLabel} className="text-sm font-medium text-foreground">
            {tBudgets("period")}
          </p>
          <ToggleButtonGroup
            isDetached
            size="sm"
            selectionMode="single"
            disallowEmptySelection
            aria-labelledby={periodLabel}
            className="flex-wrap justify-start"
            selectedKeys={[BUDGET_PERIODS.find((item) => item.value === draft.budgetPeriod)?.id ?? "none"]}
            onSelectionChange={(keys) => {
              const next = BUDGET_PERIODS.find((item) => keys.has(item.id));
              if (next) onChange({ budgetPeriod: next.value });
            }}
            isDisabled={isDisabled}
          >
            {BUDGET_PERIODS.map((item) => (
              <ToggleButton key={item.id} id={item.id}>
                {tBudgets("periods", { period: item.id })}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
          <p className="text-xs text-muted">{tBudgets("periodHint")}</p>
        </div>
      ) : null}
    </div>
  );
}
