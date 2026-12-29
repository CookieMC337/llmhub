"use client";

import type { ReactNode } from "react";
import { Checkbox } from "@heroui/react";

export default function SelectBox({
  mark,
  label,
  children,
  onChange,
}: {
  mark: "none" | "some" | "all";
  label?: string;
  children?: ReactNode;
  onChange: (on: boolean) => void;
}) {
  return (
    <Checkbox aria-label={label} isSelected={mark === "all"} isIndeterminate={mark === "some"} onChange={onChange}>
      <Checkbox.Content>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
        {children}
      </Checkbox.Content>
    </Checkbox>
  );
}
