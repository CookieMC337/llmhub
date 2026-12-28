import { useState, type ReactNode } from "react";
import { Card, Disclosure, Separator } from "@heroui/react";
import { SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import SearchSelect from "@/components/console/search-select";
import { BELOW_MD, useMediaQuery } from "@/lib/hooks/use-media-query";
import { EXPLORER_RANGES, USAGE_RANGES } from "@/lib/usage/usage-query";
import type { PickerItem } from "@/types/console";
import type { ExplorerFilterOptions, UsageQuery } from "@/types/usage";
import { TENANT_FILTERS, usageFilterState } from "./usage-query-view";
import UsageSelect from "./usage-select";

const ANY_LABEL = "__any__";

function listedWith(options: string[], value: string): PickerItem[] {
  const listed = !value || options.includes(value) ? options : [...options, value];
  return listed.map((id) => ({ id, label: id }));
}

export default function UsageFilters({
  query,
  options,
  companyView,
  labelKeys,
  onChange,
  dimensions,
}: {
  query: UsageQuery;
  options: ExplorerFilterOptions;
  companyView: boolean;
  labelKeys: string[];
  onChange: (patch: Partial<UsageQuery>) => void;
  dimensions?: ReactNode;
}) {
  const t = useTranslations("Usage");
  const tCommon = useTranslations("Common");
  const compact = useMediaQuery(BELOW_MD);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Partial<Record<(typeof TENANT_FILTERS)[number]["key"], PickerItem>>>({});
  const all = { id: "all", label: tCommon("all") };
  const fields = (
    <>
      <SearchSelect
        label={t("group.model")}
        items={[all, ...listedWith(options.models, query.model)]}
        value={query.model || all.id}
        onChange={(model) => onChange({ model: model === all.id ? "" : model })}
      />
      {TENANT_FILTERS.map(({ key, group, source }) => {
        if (key === "orgId" && companyView && !query.orgId) return null;
        const value = query[key];
        const kept = picked[key];
        const items: PickerItem[] = options[source].map((id) =>
          options.names[id] ? { id, label: options.names[id] } : { id, label: t("deleted", { group }), detail: id },
        );
        if (value && !options[source].includes(value)) {
          items.push(kept?.id === value ? kept : { id: value, label: t("withoutUsage", { group }), detail: value });
        }
        return (
          <SearchSelect
            key={key}
            label={t(`group.${group}`)}
            items={[all, ...items]}
            value={value || all.id}
            onChange={(next) => {
              const selected = items.find((item) => item.id === next);
              setPicked((current) => ({ ...current, [key]: selected }));
              onChange({ [key]: next === all.id ? "" : next });
            }}
          />
        );
      })}
      {labelKeys.length > 0 || query.labelKey ? (
        <SearchSelect
          label={t("labels.key")}
          description={dimensions ? undefined : t("labels.keyHint")}
          items={[{ id: ANY_LABEL, label: dimensions ? all.label : t("labels.anyKey") }, ...listedWith(labelKeys, query.labelKey)]}
          value={query.labelKey || ANY_LABEL}
          onChange={(next) => onChange({ labelKey: next === ANY_LABEL ? "" : next, labelValue: "" })}
        />
      ) : null}
      {query.labelKey ? (
        <SearchSelect
          label={t("labels.value")}
          items={[{ id: ANY_LABEL, label: t("labels.anyValue") }, ...listedWith(options.labelValues, query.labelValue)]}
          value={query.labelValue || ANY_LABEL}
          onChange={(next) => onChange({ labelValue: next === ANY_LABEL ? "" : next })}
        />
      ) : null}
    </>
  );

  const range = (
    <UsageSelect
      label={t("range")}
      value={query.days}
      items={(dimensions ? EXPLORER_RANGES : USAGE_RANGES).map((n) => ({ id: n, label: t("days", { n }) }))}
      onChange={(days) => onChange({ days })}
    />
  );
  const disclosure = compact ? (
    <Disclosure isExpanded={open} onExpandedChange={setOpen}>
      <Disclosure.Heading>
        <Disclosure.Trigger className="flex w-full items-center justify-between gap-2 text-sm font-medium">
          <span className="flex items-center gap-2">
            <SlidersHorizontal size={14} aria-hidden />
            {t("filters", { count: usageFilterState(query).active })}
          </span>
          <Disclosure.Indicator />
        </Disclosure.Trigger>
      </Disclosure.Heading>
      <Disclosure.Content>
        <Disclosure.Body className="grid gap-3 pt-4">{fields}</Disclosure.Body>
      </Disclosure.Content>
    </Disclosure>
  ) : null;

  if (dimensions) {
    return (
      <>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {range}
          {dimensions}
        </div>
        <Separator />
        {disclosure ?? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{fields}</div>}
      </>
    );
  }
  return (
    <>
      <div className="mb-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {range}
        {compact ? null : fields}
      </div>
      {disclosure ? <Card className="mb-5">{disclosure}</Card> : null}
    </>
  );
}
