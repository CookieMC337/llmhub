import { Card, Description, Label, Radio, RadioGroup } from "@heroui/react";
import type { LucideIcon } from "lucide-react";
import IconTile from "@/components/console/icon-tile";

export default function KeyChoiceCards<T extends string>({
  label,
  options,
  value,
  title,
  hint,
  description,
  isDisabled,
  onChange,
}: {
  label: string;
  options: readonly { id: T; icon: LucideIcon }[];
  value: T;
  title: (id: T) => string;
  hint: (id: T) => string;
  description?: string;
  isDisabled: boolean;
  onChange: (id: T) => void;
}) {
  return (
    <RadioGroup
      value={value}
      onChange={(id) => {
        const next = options.find((item) => item.id === id);
        if (next) onChange(next.id);
      }}
      isDisabled={isDisabled}
      className="gap-3"
    >
      <Label>{label}</Label>
      <div className={options.length === 2 ? "grid gap-3 sm:grid-cols-2" : "grid gap-3 sm:grid-cols-3"}>
        {options.map((item) => {
          const selected = item.id === value;
          return (
            <Card
              key={item.id}
              variant="secondary"
              className={selected ? "border border-accent bg-accent/8 p-0" : "border border-transparent p-0"}
            >
              <Radio value={item.id} className="mt-0 h-full w-full">
                <Radio.Content className="h-full w-full items-start gap-3 p-3">
                  <IconTile icon={item.icon} tone={selected ? "accent" : "neutral"} size="sm" />
                  <span className="min-w-0 flex-1 space-y-1">
                    <Label>{title(item.id)}</Label>
                    <span className="block text-xs font-normal text-muted">{hint(item.id)}</span>
                  </span>
                  <Radio.Control>
                    <Radio.Indicator />
                  </Radio.Control>
                </Radio.Content>
              </Radio>
            </Card>
          );
        })}
      </div>
      {description ? <Description>{description}</Description> : null}
    </RadioGroup>
  );
}
