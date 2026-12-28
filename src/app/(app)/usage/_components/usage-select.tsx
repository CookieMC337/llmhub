import { Label, ListBox, Select } from "@heroui/react";

export default function UsageSelect<Id extends string | number>({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: Id;
  items: { id: Id; label: string }[];
  onChange: (id: Id) => void;
}) {
  return (
    <Select
      fullWidth
      value={value}
      onChange={(key) => {
        const selected = items.find((item) => item.id === key);
        if (selected) onChange(selected.id);
      }}
    >
      <Label>{label}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox aria-label={label}>
          {items.map((item) => (
            <ListBox.Item key={item.id} id={item.id} textValue={item.label}>
              {item.label}
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
    </Select>
  );
}
