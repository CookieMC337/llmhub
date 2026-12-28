import assert from "node:assert/strict";
import { test } from "bun:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { sectionMessages } from "@/app/(app)/_components/console-messages";
import { explorerRows } from "@/app/(app)/usage/_components/explorer-rows";
import UsageBreakdown from "@/app/(app)/usage/_components/usage-breakdown";
import UsageFilters from "@/app/(app)/usage/_components/usage-filters";
import { usageExportLinks, usageFilterState } from "@/app/(app)/usage/_components/usage-query-view";
import { formats } from "@/i18n/formats";
import { loadLocaleMessages } from "@/i18n/messages";
import { DEFAULT_USAGE_QUERY, usageQueryFromSearch } from "@/lib/usage/usage-query";
import type { ExplorerRow } from "@/types/usage";

test("grouping by a label counts as one filter but only a value narrows live totals", () => {
  const grouped = { ...DEFAULT_USAGE_QUERY, labelKey: "env" };
  assert.deepEqual(usageFilterState(DEFAULT_USAGE_QUERY), { active: 0, narrowed: false });
  assert.deepEqual(usageFilterState(grouped), { active: 1, narrowed: false });
  assert.deepEqual(usageFilterState({ ...grouped, labelValue: "dev" }), { active: 1, narrowed: true });
  assert.deepEqual(usageFilterState({ ...grouped, model: "model", teamId: "team", userId: "user" }), { active: 4, narrowed: true });
});

test("usage downloads preserve the default range and send tenant filters only to chargeback", () => {
  const query = usageQueryFromSearch("?orgId=o&teamId=t&keyId=k&model=a%2Fb&labelKey=env&labelValue=a%26b&tab=overview");
  const { chargeback, pdf } = usageExportLinks(query);
  assert.equal(pdf, "/internal-api/usage/export?days=14&model=a%2Fb&labelKey=env&labelValue=a%26b");
  assert.equal(chargeback, "/internal-api/usage/chargeback?days=14&model=a%2Fb&orgId=o&teamId=t&keyId=k&labelKey=env&labelValue=a%26b");
  assert.equal(usageExportLinks({ ...DEFAULT_USAGE_QUERY, days: 7 }).pdf, "/internal-api/usage/export?days=7");
});

test("company usage renders filters and breakdowns with spend-only translations in both locales", async () => {
  const rows = [{ name: "production", spend: 10, prompt: 600, completion: 50, cacheRead: 300 }];
  const options = {
    models: [],
    orgs: ["org1"],
    teams: [],
    projects: [],
    members: [],
    keys: [],
    users: [],
    labelValues: [],
    names: { org1: "Hidden company" },
  };
  for (const locale of ["en", "de"]) {
    const messages = await loadLocaleMessages(locale, {
      Common: ["all", "none", "close", "search", "noResults"],
      ...sectionMessages("/usage", ["spend:read"], false),
    });
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        formats,
        timeZone: "UTC",
        onError: (error) => {
          throw error;
        },
        children: createElement(
          Fragment,
          null,
          createElement(UsageFilters, {
            query: { ...DEFAULT_USAGE_QUERY, labelKey: "env", labelValue: "staging", model: "selected-model" },
            options,
            companyView: true,
            labelKeys: [],
            onChange: () => {},
          }),
          createElement(UsageBreakdown, { kind: "label", rows, spend: 20, labelKey: "env" }),
          createElement(UsageBreakdown, { kind: "model", rows }),
          createElement(UsageBreakdown, { kind: "cache", rows, projectName: (id) => `Project ${id}` }),
        ),
      }),
    );
    assert.match(html, /selected-model/);
    assert.match(html, /staging/);
    assert.match(html, /Project production/);
    assert.doesNotMatch(html, /Hidden company/);
    assert.equal(html.match(/<table\b/g)?.length, 3);
  }
});

function row(id: string, label: string, cost: number, children?: ExplorerRow[]): ExplorerRow {
  return {
    id,
    label,
    cost,
    children,
    requests: 1,
    errors: 0,
    tokens: 10,
    promptTokens: 7,
    completionTokens: 3,
    cacheReadTokens: 0,
    cacheSavings: 0,
    share: 0,
  };
}

test("explorer searches parent and child names and ids, then sorts groups without mutating their breakdowns", () => {
  const rows = [row("k1", "Beta", 2, [row("p1", "Demo", 2)]), row("k2", "Alpha", 10)];
  const data = { rows, groupBy: "key", breakdownBy: "project" } as const;
  const results = (search: string, column = "cost") =>
    explorerRows(data, (dimension, item) => `${dimension} ${item.label}`, search, { column, direction: "descending" });
  assert.deepEqual(
    results("").map(({ name }) => name),
    ["key Alpha", "key Beta"],
  );
  assert.deepEqual(
    results("", "name").map(({ name }) => name),
    ["key Beta", "key Alpha"],
  );
  for (const search of ["  PROJECT deMO  ", "P1", "k1", "beta"]) {
    assert.deepEqual(
      results(search).map(({ row }) => row.id),
      ["k1"],
    );
    assert.equal(results(search)[0].children, rows[0].children);
  }
  assert.deepEqual(results("missing"), []);
  assert.equal(rows[0].id, "k1");
  const primaryOnly = explorerRows({ ...data, breakdownBy: null }, (_, item) => item.label, "p1", null);
  assert.deepEqual(primaryOnly, []);
});
