import { recordedDb } from "./support/recorded-db";
import assert from "node:assert/strict";
import { onTestFinished, test } from "bun:test";
import { spyDuringTest } from "./support/test-spies";
import { matchesWhere, selectedFields } from "./support/db-match";
import { conditionOn, equalities } from "./support/recorded-conditions";
import { overviewRefreshMode, overviewUsageForDay } from "@/app/(app)/overview/_components/overview-refresh";
import { runAsPrincipal } from "@/lib/auth/delegation";
import { hiddenFrom } from "@/lib/gateway/routing/route-pool";
import { createActionData } from "@/lib/hooks/action-data";
import { actionFail } from "@/lib/http/action-result";
import { applyLiveEvent } from "@/lib/updates/live-events";
import {
  ATTENTION_LIMIT,
  capRatio,
  failingProviders,
  liveOverview,
  nearCap,
  nextStep,
  orderSteps,
  rankAttention,
} from "@/lib/console/overview-view";
import type { ActionResult } from "@/types/actions";
import type { AuthenticatedSession, Permission } from "@/types/auth";
import type { OverviewAttention, OverviewPage } from "@/types/console";
import type { DeploymentHealthView } from "@/types/provider-health";

async function overviewFor(permissions: Permission[], orgId: string | null = "company", workspaceOrgId: string | null = null) {
  const { loadOverview } = await import("@/lib/console/overview");
  const session: AuthenticatedSession = {
    error: false,
    sessionId: "session",
    user: { id: "reader", orgId } as AuthenticatedSession["user"],
    isOwner: false,
    workspaceOrgId,
    role: null,
    permissions,
    secondFactor: "TOTP",
    ipAddress: null,
    userAgent: null,
  };
  return runAsPrincipal(session, loadOverview);
}

test("the overview refuses missing or platform-only access before reading any data", async () => {
  recordedDb.reset();
  await assert.rejects(overviewFor([], null), { code: "FORBIDDEN" });
  await assert.rejects(overviewFor(["keys:read-all", "spend:read-all"]), { code: "FORBIDDEN" });
  await assert.rejects(overviewFor(["models:read", "providers:read"]), { code: "FORBIDDEN" });
  assert.deepEqual(recordedDb.calls, []);
});

test("the overview uses one scoped weekly aggregate and fills missing UTC days in order", async () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  spyDuringTest(Date, "now").mockImplementation(() => now);
  recordedDb.reset({
    UsageDaily: {
      groupBy: () => [
        { day: "2027-01-01", requests: 2, errors: 1, cost: "0.1", promptTokens: BigInt(80), completionTokens: BigInt(30) },
        { day: "2026-12-26", requests: 6, errors: 2, cost: "0.2", promptTokens: BigInt(200), completionTokens: BigInt(50) },
      ],
    },
  });
  const page = await overviewFor(["spend:read", "keys:read"]);
  const [query] = recordedDb.called("UsageDaily", "groupBy");
  assert.ok(query);
  assert.deepEqual(equalities(query.where), [
    ["orgId", "company"],
    ["userId", "reader"],
  ]);
  assert.equal(conditionOn(query.where, "day", "gte")?.value, "2026-12-26");
  assert.equal(conditionOn(query.where, "day", "lte")?.value, "2027-01-01");
  assert.equal(recordedDb.called("UsageDaily").length, 1);
  assert.equal(page.at, now);
  const { USAGE_FEED } = await import("@/lib/usage/usage-today");
  const previous = { at: now, ...page.daily![6] };
  const update = { at: now + 1, day: "2027-01-01", requests: 4, errors: 0, spend: 0.3, tokens: 150 };
  const event = USAGE_FEED.change(previous, update);
  const live = liveOverview(page, applyLiveEvent("usage", previous, event));
  assert.deepEqual(live.week, { requests: 10, errors: 2, spend: 0.5, tokens: 400 });
  assert.equal(live.today?.requests, 4);
  assert.equal(live.daily?.at(-1)?.tokens, 150);
  assert.deepEqual(live.attention, []);
  assert.equal(liveOverview(live, update), live);
  assert.equal(liveOverview(page, { ...update, day: "2027-01-02" }), page);
  assert.deepEqual(page.daily, [
    { day: "2026-12-26", requests: 6, errors: 2, spend: 0.2, tokens: 250 },
    ...["27", "28", "29", "30", "31"].map((day) => ({ day: `2026-12-${day}`, requests: 0, errors: 0, spend: 0, tokens: 0 })),
    { day: "2027-01-01", requests: 2, errors: 1, spend: 0.1, tokens: 110 },
  ]);
  assert.deepEqual(page.today, { requests: 2, errors: 1, spend: 0.1, tokens: 110 });
  assert.deepEqual(page.week, { requests: 8, errors: 3, spend: 0.3, tokens: 360 });
  assert.deepEqual(page.attention, [{ kind: "errors", id: "errors:today", count: 1, href: "/logs" }]);
  assert.equal(page.usageHref, "/usage");
  assert.equal(page.logsHref, "/logs");
  assert.deepEqual(
    page.steps.find((step) => step.id === "request"),
    { id: "request", done: true, href: "/logs" },
  );
});

test("reconnecting with an older usage snapshot cannot roll back a newer reading", () => {
  const latest = { at: 300, day: "2027-01-01", requests: 9, errors: 1, spend: 2, tokens: 100 };
  const stale = { ...latest, at: 200, requests: 4 };
  assert.equal(applyLiveEvent("usage", latest, stale), latest);
  assert.deepEqual(applyLiveEvent("usage", stale, latest), latest);
  assert.equal(applyLiveEvent("usage", latest, { revoked: true }), null);
});

test("UTC rollover keeps the last live totals through a failed refresh until the next day's snapshot arrives", async () => {
  const midnight = Date.parse("2027-01-01T00:00:00Z");
  let now = midnight - 60_000;
  spyDuringTest(Date, "now").mockImplementation(() => now);
  recordedDb.reset();
  const seed = await overviewFor(["spend:read"]);
  const latest = { at: midnight - 1, day: "2026-12-31", requests: 9, errors: 1, spend: 2, tokens: 100 };
  const next = { at: midnight + 1, day: "2027-01-01", requests: 2, errors: 0, spend: 0.1, tokens: 20 };
  const first = overviewUsageForDay(seed, { ...latest, at: midnight - 10_000, requests: 4 }, null);
  const current = overviewUsageForDay(seed, latest, first);
  const visible = liveOverview(seed, current);
  assert.equal(visible.today?.requests, 9);
  assert.equal(visible.steps[0].done, true);
  assert.equal(visible.attention[0].kind, "errors");

  now = midnight;
  recordedDb.reset({ UsageDaily: { groupBy: () => [{ day: latest.day, requests: latest.requests, errors: latest.errors }] } });
  let response: ActionResult<OverviewPage> = actionFail("REQUEST_FAILED");
  const store = createActionData<OverviewPage>(async () => response, seed);
  onTestFinished(
    store.subscribe(
      () => {},
      () => {},
    ),
  );
  const beforeReplacement = () => {
    const { data } = store.read();
    assert.ok(data);
    assert.equal(overviewRefreshMode(data, next, "open"), "rollover");
    const held = overviewUsageForDay(data, next, current);
    assert.equal(held, current);
    assert.deepEqual(liveOverview(data, held), visible);
  };
  store.reload();
  assert.equal(store.read().pending, true);
  beforeReplacement();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(store.read().error, "REQUEST_FAILED");
  beforeReplacement();
  response = await overviewFor(["spend:read"]);
  store.reload();
  await new Promise<void>((resolve) => setImmediate(resolve));
  const { data } = store.read();
  assert.ok(data);
  assert.equal(overviewRefreshMode(data, next, "open"), "live");
  const updated = liveOverview(data, overviewUsageForDay(data, next, current));
  assert.equal(updated.today?.requests, 2);
  assert.equal(updated.week?.requests, 11);
  assert.deepEqual(updated.attention, []);
});

test("losing access or clearing the scope discards any usage held across midnight", async () => {
  const midnight = Date.parse("2027-01-01T00:00:00Z");
  spyDuringTest(Date, "now").mockImplementation(() => midnight - 60_000);
  recordedDb.reset();
  const seed = await overviewFor(["spend:read"]);
  const current = { day: "2026-12-31", at: midnight - 1, requests: 9, errors: 0, spend: 2, tokens: 100 };
  const next = { ...current, day: "2027-01-01", at: midnight };
  const store = createActionData<OverviewPage>(async () => actionFail("FORBIDDEN"), seed);
  onTestFinished(
    store.subscribe(
      () => {},
      () => {},
    ),
  );
  assert.equal(overviewUsageForDay(store.read().data, next, current), current);
  store.reload();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(store.read().error, "FORBIDDEN");
  assert.equal(overviewUsageForDay(store.read().data, next, current), null);
  assert.equal(overviewUsageForDay(seed, null, current), null);
  assert.equal(overviewUsageForDay({ ...seed, daily: null }, next, current), null);
});

test("an idle week retains the first request and limits all-spend access to the selected company", async () => {
  recordedDb.reset({ UsageDaily: { first: () => ({ day: "2020-01-01" }) } });
  const page = await overviewFor(["spend:read", "spend:read-all", "playground:use"]);
  assert.deepEqual(equalities(recordedDb.called("UsageDaily", "groupBy")[0].where), [["orgId", "company"]]);
  const [history] = recordedDb.called("UsageDaily", "first");
  assert.deepEqual(equalities(history.where), [["orgId", "company"]]);
  assert.equal(conditionOn(history.where, "day", "lt")?.value, page.daily?.[0].day);
  assert.equal(conditionOn(history.where, "requests", "gt")?.value, 0);
  assert.deepEqual(page.steps, [{ id: "request", done: true, href: "/developer?tab=playground" }]);
  assert.equal(page.daily?.length, 7);
  assert.deepEqual(page.today, { requests: 0, errors: 0, spend: 0, tokens: 0 });
  assert.deepEqual(page.week, page.today);
  assert.deepEqual(page.attention, []);
});

test("a personal request step stays open when only other users or companies have activity", async () => {
  const history = [
    { orgId: "company", userId: "another", requests: 1, day: "2020-01-01" },
    { orgId: "other", userId: "reader", requests: 1, day: "2020-01-01" },
    { orgId: "company", userId: "reader", requests: 0, day: "2020-01-01" },
  ];
  recordedDb.reset({ UsageDaily: { first: ({ where }) => history.find((row) => matchesWhere(row, where)) ?? null } });
  const page = await overviewFor(["spend:read", "keys:read-all"]);
  assert.deepEqual(page.steps, [{ id: "request", done: false, href: "/logs" }]);
  assert.equal(page.keys, null);
  assert.deepEqual(
    recordedDb.calls.map((call) => call.model),
    ["UsageDaily", "UsageDaily"],
  );
});

test("personal API key counts respect holds, ignore expired pauses, and only read the needed fields", async () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  spyDuringTest(Date, "now").mockImplementation(() => now);
  const paused = { paused: true, pausedUntil: null };
  const ended = { paused: true, pausedUntil: new Date(now) };
  const rows = [
    {},
    { blocked: true },
    paused,
    { member: paused },
    { project: paused },
    { team: { paused: true, pausedUntil: new Date(now + 1) } },
    { org: paused },
    { ...ended, member: ended, team: ended, org: ended },
  ];
  const own = { userId: "reader", orgId: "company", kind: "api", spend: "0", maxBudget: "0", connectShare: null };
  const records = [
    ...rows.map((row, id) => ({ ...own, id: String(id), ...row })),
    { ...own, id: "shared", connectShare: { id: "share" } },
    { ...own, id: "mcp", kind: "mcp" },
    { ...own, id: "oauth", kind: "oauth" },
    { ...own, id: "other-company", orgId: "other" },
    { ...own, id: "other-user", userId: "other" },
  ];
  recordedDb.reset({ VirtualKey: { all: ({ where }) => records.filter((row) => matchesWhere(row, where)) } });
  const page = await overviewFor(["keys:read", "spend:read-all"]);
  assert.deepEqual(page.keys, { total: 8, active: 2 });
  assert.deepEqual(page.steps, [{ id: "key", done: true, href: "/keys" }]);
  assert.equal(recordedDb.calls.length, 1);
  const [query] = recordedDb.called("VirtualKey", "all");
  assert.deepEqual(selectedFields(query), ["id", "keyAlias", "prefix", "spend", "maxBudget", "blocked", "paused", "pausedUntil"]);
  const includes = query.steps.filter((step) => step.method === "include");
  assert.deepEqual(includes.map((step) => step.args[0]).sort(), ["member", "org", "project", "team"]);
  for (const step of includes) assert.deepEqual(step.args[1], { steps: [{ method: "select", args: ["paused", "pausedUntil"] }] });
});

test("switching into a company confines all reads to the workspace and aggregates only relevant active boosts", async () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  spyDuringTest(Date, "now").mockImplementation(() => now);
  const key = { keyAlias: "Key", prefix: "prefix", spend: "90", maxBudget: "100", blocked: false, paused: false, pausedUntil: null };
  recordedDb.reset({
    Organization: { all: () => [{ id: "selected", alias: "Company", spend: "90", maxBudget: "100" }] },
    VirtualKey: {
      all: () => [
        { ...key, id: "boosted" },
        { ...key, id: "a/b", keyAlias: "" },
        { ...key, id: "low", spend: "5" },
      ],
    },
    UsageDaily: { groupBy: () => [{ day: "2027-01-01", requests: 1 }] },
    TempBudget: {
      groupBy: ({ where }) => {
        const applies = (entityType: string, entityId: string, until = new Date(now + 1)) =>
          matchesWhere({ entityType, entityId, until }, where);
        assert.ok(applies("org", "selected"));
        assert.ok(applies("key", "boosted"));
        assert.ok(applies("key", "a/b"));
        assert.equal(applies("org", "other"), false);
        assert.equal(applies("key", "selected"), false);
        assert.equal(applies("key", "low"), false);
        assert.equal(applies("key", "other"), false);
        assert.equal(applies("org", "selected", new Date(now)), false);
        return [
          { entityType: "org", entityId: "selected", amount: "12.5" },
          { entityType: "key", entityId: "boosted", amount: "100" },
        ];
      },
    },
  });
  const page = await overviewFor(
    ["tenancy:read", "keys:read", "keys:read-all", "spend:read", "spend:read-all", "models:read", "providers:read"],
    null,
    "selected",
  );
  assert.deepEqual(recordedDb.calls.map((call) => call.model).sort(), ["Organization", "TempBudget", "UsageDaily", "VirtualKey"]);
  const [org] = recordedDb.called("Organization");
  assert.deepEqual(equalities(org.where), [["id", "selected"]]);
  assert.deepEqual(selectedFields(org), ["id", "alias", "spend", "maxBudget"]);
  assert.deepEqual(Object.fromEntries(equalities(recordedDb.called("VirtualKey")[0].where)), { orgId: "selected", kind: "api" });
  assert.deepEqual(equalities(recordedDb.called("UsageDaily")[0].where), [["orgId", "selected"]]);
  assert.equal(page.providers, null);
  assert.deepEqual(
    page.steps.map((step) => step.id),
    ["key", "request"],
  );
  assert.deepEqual(page.attention, [
    { kind: "budget", id: "company:selected", target: "company", name: "Company", ratio: 0.8, href: "/companies" },
    { kind: "budget", id: "key:a/b", target: "key", name: "prefix", ratio: 0.9, href: "/keys/a%2Fb" },
  ]);
});

test("company-only reads fail closed for a missing workspace and skip directory details on the platform", async () => {
  recordedDb.reset();
  await assert.rejects(overviewFor(["tenancy:read"], null, "gone"), /NOT_FOUND/);
  assert.deepEqual(
    recordedDb.calls.map((call) => call.model),
    ["Organization"],
  );
  recordedDb.reset({ Organization: { all: () => [{ id: "c/1", alias: "One", spend: "120", maxBudget: "100" }] } });
  const page = await overviewFor(["tenancy:read"], null);
  assert.deepEqual(
    recordedDb.calls.map((call) => call.model),
    ["Organization", "TempBudget"],
  );
  assert.deepEqual(page.steps, [{ id: "company", done: true, href: "/companies" }]);
  assert.deepEqual(page.attention, [{ kind: "budget", id: "company:c/1", target: "company", name: "One", ratio: 1, href: "/companies/c%2F1" }]);
});

test("the model setup query matches public route visibility without loading provider policies", async () => {
  const internal = { kind: "openai", provider: { kind: "openai", internal: true } };
  const visible = { kind: "openai", provider: { kind: "openai", internal: false } };
  const cases = [
    [],
    [internal],
    [internal, visible],
    [{ kind: "openai", provider: null }],
    [{ ...internal, kind: "claude" }],
    [{ kind: "openai", provider: { kind: "claude", internal: true } }],
  ];
  for (const deployments of cases) {
    recordedDb.reset({ ModelGroup: { first: ({ where }) => (matchesWhere({ deployments }, where) ? { alias: "model" } : null) } });
    const page = await overviewFor(["models:read"], null);
    assert.deepEqual(page.steps, [{ id: "model", done: !hiddenFrom("api", deployments), href: "/models" }]);
    assert.equal(recordedDb.calls.length, 1);
    assert.deepEqual(selectedFields(recordedDb.called("ModelGroup", "first")[0]), ["alias"]);
    assert.equal(page.providers, null);
  }
});

test("a platform overview with recent traffic needs no historical, directory, or boost lookups", async () => {
  const now = Date.parse("2027-01-01T00:00:00Z");
  spyDuringTest(Date, "now").mockImplementation(() => now);
  recordedDb.reset({
    ProviderConnection: { aggregate: () => ({ providers: 2 }) },
    ModelGroup: { first: () => ({ alias: "model" }) },
    Organization: { all: () => [{ id: "org", alias: "One", spend: "15", maxBudget: "20" }] },
    VirtualKey: { all: () => [{ id: "key", spend: "0", maxBudget: "0", blocked: false, paused: false, pausedUntil: null }] },
    UsageDaily: { groupBy: () => [{ day: "2026-12-27", requests: 2 }] },
  });
  const page = await overviewFor(["providers:read", "models:read", "tenancy:read", "keys:read", "spend:read"], null);
  assert.deepEqual(recordedDb.calls.map((call) => call.model).sort(), [
    "Deployment",
    "ModelGroup",
    "Organization",
    "ProviderConnection",
    "UsageDaily",
    "VirtualKey",
  ]);
  assert.deepEqual(page.providers, { total: 2, online: 2 });
  assert.deepEqual(
    page.steps.filter((step) => step.done).map((step) => step.id),
    ["provider", "model", "company", "key", "request"],
  );
  assert.deepEqual(page.attention, []);
});

test("the overview skips usage data and links without spend access", async () => {
  recordedDb.reset();
  const page = await overviewFor(["keys:read"]);
  assert.deepEqual(recordedDb.called("UsageDaily"), []);
  assert.equal(page.canEmbed, true);
  assert.equal(page.daily, null);
  assert.equal(page.today, null);
  assert.equal(page.week, null);
  assert.equal(page.usageHref, null);
  assert.equal(page.logsHref, null);
});

test("the widget link is available to platform overseers even without an embeddable metric", async () => {
  recordedDb.reset();
  assert.equal((await overviewFor(["models:read"], null)).canEmbed, false);
  assert.equal((await overviewFor(["models:read", "settings:manage"], null)).canEmbed, true);
});

function deployment(input: Partial<DeploymentHealthView> & Pick<DeploymentHealthView, "provider">): DeploymentHealthView {
  return {
    id: input.provider,
    alias: "gpt",
    model: "gpt",
    kind: "openai",
    attempts: 0,
    failures: 0,
    errorRate: 0,
    p50: null,
    p95: null,
    trips: 0,
    cooldownUntil: null,
    rejected: false,
    account: "",
    providerId: null,
    cooldown: null,
    ...input,
  };
}

test("a budget is near its cap from 80 percent and never without a cap", () => {
  assert.equal(capRatio(5, 0), null);
  assert.equal(nearCap(capRatio(79, 100)), false);
  assert.equal(nearCap(capRatio(80, 100)), true);
  assert.equal(nearCap(capRatio(120, 100)), true);
  assert.equal(nearCap(null), false);
});

test("providers count as failing while cooling down or after repeated errors", () => {
  const now = 1_000;
  const rows = [
    deployment({ provider: "Healthy", attempts: 40, failures: 1, errorRate: 0.025 }),
    deployment({ provider: "Flaky", attempts: 4, failures: 3, errorRate: 0.75 }),
    deployment({ provider: "Flaky", attempts: 2, failures: 2, errorRate: 1 }),
    deployment({ provider: "Paused", cooldownUntil: now + 10 }),
    deployment({ provider: "Recovered", cooldownUntil: now - 10 }),
    deployment({ provider: "Sparse", attempts: 2, failures: 2, errorRate: 1 }),
  ];
  assert.deepEqual(failingProviders(rows, now), [
    { name: "Paused", failures: 0, cooling: true },
    { name: "Flaky", failures: 3, cooling: false },
  ]);
});

test("attention lists exhausted budgets and paused providers first and stays short", () => {
  const errors: OverviewAttention = { kind: "errors", id: "errors", count: 3, href: "/logs" };
  const near: OverviewAttention = { kind: "budget", id: "near", target: "key", name: "a", ratio: 0.9, href: null };
  const over: OverviewAttention = { kind: "budget", id: "over", target: "company", name: "b", ratio: 1.2, href: null };
  const paused: OverviewAttention = { kind: "provider", id: "paused", name: "p", failures: 0, cooling: true, href: null };
  assert.deepEqual(
    rankAttention([errors, near, over, paused]).map((item) => item.id),
    ["over", "paused", "near", "errors"],
  );
  const many = Array.from({ length: ATTENTION_LIMIT + 3 }, (_, index) => ({ ...near, id: `n${index}` }));
  assert.equal(rankAttention(many).length, ATTENTION_LIMIT);
});

test("setup steps keep the product order and point at the first open step", () => {
  const steps = orderSteps([
    { id: "key", done: false, href: "/keys" },
    { id: "provider", done: true, href: "/providers" },
    { id: "request", done: false, href: null },
  ]);
  assert.deepEqual(
    steps.map((step) => step.id),
    ["provider", "key", "request"],
  );
  assert.equal(nextStep(steps)?.id, "key");
  assert.equal(nextStep(steps.map((step) => ({ ...step, done: true }))), null);
});
