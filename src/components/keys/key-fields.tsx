"use client";

import { Description, FieldError, Label, Switch, TextArea, TextField, ToggleButton, ToggleButtonGroup } from "@heroui/react";
import { useId } from "react";
import { useFormatter, useTranslations } from "next-intl";
import MultiPicker from "@/components/console/multi-picker";
import { KEY_ENDPOINTS } from "@/lib/gateway/access/key-restrictions";
import { useClock } from "@/lib/hooks/use-clock";
import { invalidIps, KEY_EXPIRY_DAYS } from "@/lib/keys/draft";
import type { KeyFieldProps } from "./key-field-props";

export function ExpiryField({ days, isDisabled, onChange }: { days: number; isDisabled: boolean; onChange: (days: number) => void }) {
  const t = useTranslations("Keys");
  const format = useFormatter();
  const now = useClock(60_000);
  const label = useId();
  return (
    <div className="space-y-2">
      <p id={label} className="text-sm font-medium text-foreground">
        {t("fields.expiry")}
      </p>
      <ToggleButtonGroup
        fullWidth
        size="sm"
        selectionMode="single"
        disallowEmptySelection
        aria-labelledby={label}
        selectedKeys={[String(days)]}
        onSelectionChange={(keys) => {
          const next = KEY_EXPIRY_DAYS.find((item) => keys.has(String(item)));
          if (next !== undefined) onChange(next);
        }}
        isDisabled={isDisabled}
      >
        {KEY_EXPIRY_DAYS.map((item, index) => (
          <ToggleButton key={item} id={String(item)}>
            {index > 0 ? <ToggleButtonGroup.Separator /> : null}
            {t("fields.expiryOption", { days: item })}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <p className="text-xs text-muted">
        {days > 0
          ? t("fields.expiryOn", { date: format.dateTime(new Date(now.getTime() + days * 86_400_000), "short") })
          : t("fields.expiryNever")}
      </p>
    </div>
  );
}

export function IpAllowlistField({ value, isDisabled, onChange }: { value: string; isDisabled: boolean; onChange: (value: string) => void }) {
  const t = useTranslations("Keys");
  const format = useFormatter();
  const invalid = invalidIps(value);
  return (
    <TextField fullWidth value={value} onChange={onChange} isDisabled={isDisabled} isInvalid={invalid.length > 0}>
      <Label>{t("fields.allowedIps")}</Label>
      <TextArea rows={3} placeholder="2001:db8::10" />
      {invalid.length ? (
        <FieldError>{t("fields.allowedIpsInvalid", { ips: format.list(invalid, { type: "conjunction" }) })}</FieldError>
      ) : (
        <Description>{t("fields.allowedIpsHint")}</Description>
      )}
    </TextField>
  );
}

export function EndpointsField({ draft, isDisabled, onChange }: KeyFieldProps) {
  const t = useTranslations("Keys");
  return (
    <MultiPicker
      label={t("fields.endpoints")}
      description={t("fields.endpointsHint")}
      placeholder={t("fields.endpointsPlaceholder")}
      searchLabel={t("fields.search")}
      emptyLabel={t("fields.noResults")}
      items={KEY_ENDPOINTS.map((endpoint) => ({
        id: endpoint,
        label: t("endpoints.name", { endpoint }),
        detail: t("endpoints.paths", { endpoint }),
      }))}
      selected={draft.endpoints}
      onChange={(ids) => onChange({ endpoints: KEY_ENDPOINTS.filter((endpoint) => ids.includes(endpoint)) })}
      isDisabled={isDisabled}
    />
  );
}

export function KeySwitchField({
  label,
  description,
  isSelected,
  isDisabled,
  onChange,
}: {
  label: string;
  description: string;
  isSelected: boolean;
  isDisabled: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Switch isSelected={isSelected} onChange={onChange} isDisabled={isDisabled}>
      <Switch.Content>
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
        <Label>{label}</Label>
      </Switch.Content>
      <Description>{description}</Description>
    </Switch>
  );
}
