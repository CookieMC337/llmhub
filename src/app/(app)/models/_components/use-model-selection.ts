import { useState } from "react";
import { selectionView, withSelection, type BulkRow } from "./model-selection";

export function useModelSelection(visible: readonly BulkRow[], existing: readonly BulkRow[]) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());

  return {
    ...selectionView(selected, visible, existing),
    markOf: (aliases: readonly string[]) => {
      const count = aliases.filter((alias) => selected.has(alias)).length;
      return !count ? "none" : count === aliases.length ? "all" : "some";
    },
    set: (aliases: readonly string[], on: boolean) => setSelected((current) => withSelection(current, aliases, on)),
    clear: () => setSelected(new Set()),
  } as const;
}

export type ModelSelection = ReturnType<typeof useModelSelection>;
