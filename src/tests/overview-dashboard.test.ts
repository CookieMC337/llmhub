import { recordedDb } from "./support/recorded-db";
import { setRequest } from "./support/next-headers-stub";
import { redirectOf, sessionRow, signedIn } from "./support/console-session";
import assert from "node:assert/strict";
import { test } from "bun:test";
import { createElement, type ReactElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { sectionMessages } from "@/app/(app)/_components/console-messages";
import ConsoleUserProvider from "@/app/(app)/_components/console-user";
import OverviewLoading from "@/app/(app)/overview/loading";
import OverviewPage from "@/app/(app)/overview/page";
import { loadOverviewAction } from "@/app/(app)/overview/_action";
import OverviewDashboard from "@/app/(app)/overview/_components/overview-dashboard";
import { overviewRefreshMode } from "@/app/(app)/overview/_components/overview-refresh";
import { formats } from "@/i18n/formats";
import { loadLocaleMessages } from "@/i18n/messages";
import { overviewTotals } from "@/lib/console/overview-view";
import type { Permission } from "@/types/auth";
import type { OverviewPage as OverviewData } from "@/types/console";

const today = { day: "2026-12-28", requests: 42, spend: 4.2, tokens: 200, errors: 2 };
const snapshot: OverviewData = {
  at: Date.parse(today.day),
  ...overviewTotals([today]),
  keys: null,
  providers: null,
  steps: [],
  usageHref: null,
  logsHref: null,
  canEmbed: false,
  attention: [],
  concepts: [],
};

async function render(children: ReactElement, permissions: Permission[], locale = "en") {
  const messages = await loadLocaleMessages(locale, {
    Common: ["refresh", "notLoaded", "loading", "retry", "loadFailed"],
    Error: ["code.shared"],
    ...sectionMessages("/overview", permissions),
  });
  const stream = await renderToReadableStream(
    createElement(NextIntlClientProvider, {
      locale,
      timeZone: "UTC",
      formats,
      messages,
      onError: (error) => {
        throw error;
      },
      children: createElement(ConsoleUserProvider, { user: { username: "test", email: "" }, permissions, children }),
    }),
  );
  await stream.allReady;
  return new Response(stream).text();
}

test("the overview page independently guards its first read even if the layout is reused", async () => {
  setRequest();
  recordedDb.reset();
  assert.equal(await redirectOf(OverviewPage), "/account/login");
  assert.equal(recordedDb.calls.length, 0);
  await signedIn();
  recordedDb.reset({ Session: { first: () => sessionRow([]) } });
  assert.equal(await redirectOf(OverviewPage), "/");
  assert.deepEqual(
    recordedDb.calls.map((call) => call.model),
    ["Session"],
  );
});

test("a missed switch never returns another company's dashboard under the previous heading", async () => {
  await signedIn();
  recordedDb.reset({ Session: { first: () => sessionRow(["keys:read"], { orgId: "current" }) } });
  for (const expected of [null, "previous"]) {
    const result = await loadOverviewAction(expected);
    assert.ok("error" in result && result.error === "INVALID_SCOPE");
  }
  assert.equal(recordedDb.called("VirtualKey").length, 0);
  const current = await loadOverviewAction("current");
  assert.ok("keys" in current);
});

test("the server renders the permitted dashboard without a client fetch or unrelated translation catalogs", async () => {
  await signedIn();
  recordedDb.reset({ Session: { first: () => sessionRow(["keys:read"]) } });
  const page = await OverviewPage();
  assert.deepEqual(Object.keys(page.props).sort(), ["initialCompanyId", "initialResult"]);
  assert.equal(recordedDb.called("VirtualKey", "all").length, 1);
  assert.deepEqual(recordedDb.called("UsageDaily"), []);
  const reads = recordedDb.calls.length;
  const html = await render(page, ["keys:read"]);
  assert.match(html, /Active API keys/);
  assert.doesNotMatch(html, /Requests today|Providers online|Refreshing every|aria-busy="true"/);
  assert.equal(recordedDb.calls.length, reads);
});

test("the initial usage totals and trend summary render before hydration in both locales", async () => {
  const dashboard = createElement(OverviewDashboard, { initialCompanyId: null, initialResult: snapshot });
  const en = await render(dashboard, ["spend:read"]);
  assert.match(en, /Requests today/);
  assert.match(en, /Daily average/);
  assert.match(en, /Peak · Dec 28/);
  assert.doesNotMatch(en, /Refreshing every/);
  const de = await render(dashboard, ["spend:read"], "de");
  assert.match(de, /Anfragen heute/);
  assert.match(de, /Tagesdurchschnitt/);
  assert.match(de, /Höchstwert · 28/);
});

test("a failed server read offers a localized retry without publishing partial metrics", async () => {
  await signedIn();
  recordedDb.reset({
    Session: { first: () => sessionRow(["spend:read"]) },
    UsageDaily: {
      groupBy: () => {
        throw new Error("REQUEST_FAILED");
      },
    },
  });
  const html = await render(await OverviewPage(), ["spend:read"], "de");
  assert.match(html, /Diese Seite konnte nicht geladen werden/);
  assert.match(html, /Erneut versuchen/);
  assert.doesNotMatch(html, /REQUEST_FAILED|Anfragen heute|Tagesdurchschnitt/);
});

test("both the route and a mismatched workspace only show placeholders for permitted metrics", async () => {
  const html = await render(createElement(OverviewDashboard, { initialCompanyId: "another-company", initialResult: snapshot }), ["keys:read"]);
  assert.match(html, /aria-busy="true"/);
  assert.match(html, /Active API keys/);
  assert.doesNotMatch(html, /Requests today|Daily average|Providers online/);
  const de = await render(createElement(OverviewLoading), ["spend:read"], "de");
  assert.match(de, /Anfragen heute/);
  assert.doesNotMatch(de, /Aktive API-Keys|Anbieter online/);
});

test("the loading and loaded overview keep permitted metrics in the same order", async () => {
  const keys = { active: 2, total: 3 };
  const providers = { online: 1, total: 2 };
  const usage = ["Requests today", "Spend today"];
  const scenarios: { permissions: Permission[]; data: OverviewData; labels: string[] }[] = [
    {
      permissions: ["keys:read", "providers:read"],
      data: { ...snapshot, daily: null, today: null, week: null, keys, providers },
      labels: ["Active API keys", "Providers online"],
    },
    {
      permissions: ["spend:read", "keys:read"],
      data: { ...snapshot, keys },
      labels: [...usage, "Tokens today", "Active API keys"],
    },
    {
      permissions: ["spend:read", "keys:read", "providers:read"],
      data: { ...snapshot, keys, providers },
      labels: [...usage, "Active API keys", "Providers online"],
    },
  ];

  for (const { permissions, data, labels } of scenarios) {
    const loading = await render(createElement(OverviewLoading), permissions);
    const loaded = await render(createElement(OverviewDashboard, { initialCompanyId: null, initialResult: data }), permissions);
    for (const html of [loading, loaded]) {
      assert.deepEqual(html.match(/Requests today|Spend today|Tokens today|Active API keys|Providers online/g), labels);
    }
  }
});

test("only eligible usage snapshots request fallback polling or a UTC day rollover", () => {
  const event = { ...today, at: snapshot.at + 1 };
  assert.equal(overviewRefreshMode(null, event, "open"), "manual");
  assert.equal(overviewRefreshMode({ ...snapshot, daily: null }, event, "lost"), "manual");
  assert.equal(overviewRefreshMode(snapshot, null, "connecting"), "connecting");
  assert.equal(overviewRefreshMode(snapshot, null, "open"), "connecting");
  assert.equal(overviewRefreshMode(snapshot, event, "open"), "live");
  assert.equal(overviewRefreshMode(snapshot, event, "lost"), "polling");
  assert.equal(overviewRefreshMode(snapshot, null, "unsupported"), "polling");
  assert.equal(overviewRefreshMode(snapshot, { ...event, day: "2026-12-29" }, "open"), "rollover");
  assert.equal(overviewRefreshMode(snapshot, { ...event, day: "2026-12-29", at: snapshot.at - 1 }, "open"), "connecting");
});
