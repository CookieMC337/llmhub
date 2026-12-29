import type { BulkResult, RouteState } from "@/types/models";
import type { CatalogGroupState } from "@/types/model-catalog";

export type BulkAction = "enable" | "disable" | "delete";

export type BulkRow = { alias: string; state: CatalogGroupState; routing: RouteState };

export type SelectionView = { chosen: BulkRow[]; hidden: number; mark: "none" | "some" | "all" };

export function selectionView(selected: ReadonlySet<string>, visible: readonly BulkRow[], existing: readonly BulkRow[]): SelectionView {
  const chosen = visible.filter((row) => selected.has(row.alias));
  const total = existing.filter((row) => selected.has(row.alias)).length;
  return {
    chosen,
    hidden: total - chosen.length,
    mark: !chosen.length ? "none" : chosen.length === visible.length ? "all" : "some",
  };
}

export function withSelection(selected: ReadonlySet<string>, aliases: readonly string[], on: boolean): Set<string> {
  const next = new Set(selected);
  for (const alias of aliases) {
    if (on) next.add(alias);
    else next.delete(alias);
  }
  return next;
}

export function targetsOf(action: BulkAction, chosen: readonly BulkRow[]): BulkRow[] {
  return chosen.filter((row) => {
    if (action === "delete") return row.state !== "missing";
    return (row.state === "active") !== (action === "enable");
  });
}

function goneAliases(result: BulkResult): string[] {
  return result.failed.filter((failure) => failure.code === "NOT_FOUND").map((failure) => failure.alias);
}

export function afterBulk<T extends { alias: string; enabled: boolean }>(groups: readonly T[], action: BulkAction, result: BulkResult): T[] {
  const gone = new Set(action === "delete" ? [...result.done, ...goneAliases(result)] : goneAliases(result));
  const done = new Set(result.done);
  return groups
    .filter((group) => !gone.has(group.alias))
    .map((group) => (action !== "delete" && done.has(group.alias) ? { ...group, enabled: action === "enable" } : group));
}
