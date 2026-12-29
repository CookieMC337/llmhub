import assert from "node:assert/strict";
import { test } from "bun:test";
import { afterBulk, selectionView, targetsOf, withSelection, type BulkRow } from "@/app/(app)/models/_components/model-selection";
import { groupRouting, matchesRoute, routedProviders } from "@/app/(app)/models/_components/route-filter";
import type { ModelGroupView, ProviderOpt } from "@/types/models";

function row(alias: string, over: Partial<BulkRow> = {}): BulkRow {
  return { alias, state: "active", routing: "usable", ...over };
}

function provider(id: string, enabled = true): ProviderOpt {
  return { id, name: id.toUpperCase(), kind: "openai", enabled, baseUrl: "", hasApiKey: true, internal: false };
}

function group(...providerIds: (string | null)[]): Pick<ModelGroupView, "deployments"> {
  return {
    deployments: providerIds.map((providerId, index) => ({
      id: `d${index}`,
      kind: "openai",
      baseUrl: "",
      model: "m",
      weight: 1,
      costInput: 0,
      costOutput: 0,
      providerId,
    })),
  };
}

const all = [row("a"), row("b", { state: "disabled" }), row("c", { state: "missing", routing: "none" }), row("d")];
const names = (rows: readonly BulkRow[]) => rows.map((item) => item.alias);

test("a filter keeps hidden models out of every action and brings them back when it is cleared", () => {
  const selected = withSelection(new Set(), names(all), true);
  const filtered = selectionView(selected, [all[0]!, all[1]!], all);
  assert.deepEqual(names(filtered.chosen), ["a", "b"]);
  assert.equal(filtered.hidden, 2);
  assert.equal(filtered.mark, "all");
  assert.deepEqual(names(targetsOf("delete", filtered.chosen)), ["a", "b"]);

  const none = selectionView(selected, [], all);
  assert.deepEqual([none.chosen.length, none.hidden, none.mark], [0, 4, "none"]);
  assert.equal(selectionView(selected, all, all).hidden, 0);
});

test("selecting the visible models adds to the hidden selection and clearing them leaves it alone", () => {
  const first = withSelection(new Set(["d"]), ["a", "b"], true);
  assert.deepEqual([...first].sort(), ["a", "b", "d"]);
  assert.deepEqual([...withSelection(first, ["a", "b"], false)], ["d"]);
  assert.equal(selectionView(first, all, all).mark, "some");
});

test("models that no longer exist are neither chosen nor counted as hidden", () => {
  const view = selectionView(new Set(["a", "removed"]), all, all);
  assert.deepEqual(names(view.chosen), ["a"]);
  assert.equal(view.hidden, 0);
});

test("each action covers only the models it changes", () => {
  assert.deepEqual(names(targetsOf("enable", all)), ["b", "c"]);
  assert.deepEqual(names(targetsOf("disable", all)), ["a", "d"]);
  assert.deepEqual(names(targetsOf("delete", all)), ["a", "b", "d"]);
});

test("the list follows the server result and drops models that were already gone", () => {
  const groups = [
    { alias: "a", enabled: true },
    { alias: "b", enabled: true },
    { alias: "c", enabled: true },
  ];
  const failed = [{ alias: "b", code: "NOT_FOUND" }];
  assert.deepEqual(afterBulk(groups, "delete", { done: ["a"], failed }), [{ alias: "c", enabled: true }]);
  assert.deepEqual(afterBulk(groups, "disable", { done: ["a"], failed }), [
    { alias: "a", enabled: false },
    { alias: "c", enabled: true },
  ]);
});

test("the provider filter separates models without a provider from paused and own endpoints", () => {
  const providers = [provider("on"), provider("off", false), provider("unused")];
  const cases = [
    { group: group(), routing: "none" },
    { group: group("off"), routing: "paused" },
    { group: group("off", "on"), routing: "usable" },
    { group: group(null), routing: "usable" },
  ] as const;
  for (const item of cases) assert.equal(groupRouting(item.group, providers), item.routing);

  const matching = (filter: string) => cases.filter((item) => matchesRoute(item.group, item.routing, filter)).length;
  assert.equal(matching("all"), 4);
  assert.equal(matching("none"), 1);
  assert.equal(matching("paused"), 1);
  assert.equal(matching("provider:off"), 2);
  assert.deepEqual(
    routedProviders(
      cases.map((item) => item.group),
      providers,
    ),
    [
      { id: "provider:on", label: "ON" },
      { id: "provider:off", label: "OFF" },
    ],
  );
});
