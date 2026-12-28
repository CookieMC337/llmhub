import assert from "node:assert/strict";
import { test, jest, onTestFinished } from "bun:test";
import { spyDuringTest } from "./support/test-spies";
import { recordedDb, type DbCall } from "./support/recorded-db";
import { selectedFields } from "./support/db-match";
import type { LiveFeed, LiveTopic } from "@/types/live";
import type { LimitSnapshot } from "@/types/providers";
import type { SpendScope } from "@/types/structure";
import type { UpdaterSnapshot } from "@/types/updates";

const SNAPSHOT: UpdaterSnapshot = {
  build: { version: "v2026.10.20.abc1234", startedAt: "2026-10-20T09:00:00.000Z" },
  updater: null,
  updating: false,
};

type Counter = { state: number };

function counterFeed(
  topic: LiveTopic,
  permission: LiveFeed<Counter>["permission"],
  loads: SpendScope[],
): LiveFeed<Counter> & { bump: () => void } {
  let value = 1;
  return {
    topic,
    permission,
    pollMs: 60_000,
    minGapMs: 0,
    scopeKey: (scope) => `${scope.orgId ?? ""}|${scope.userId ?? ""}`,
    async load(scope) {
      loads.push(scope);
      return { state: value };
    },
    full: (state) => ({ at: 1, value: state.state, scope: "full" }),
    change: (previous, next) => (previous.state === next.state ? null : { at: 2, value: next.state }),
    bump: () => {
      value += 1;
    },
  };
}

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, done: (text: string) => boolean) {
  const decoder = new TextDecoder();
  let text = "";
  while (!done(text)) {
    const chunk = await reader.read();
    if (chunk.done) break;
    text += decoder.decode(chunk.value);
  }
  return text;
}

const CHECKED_AT = Date.parse("2026-10-20T10:00:00.000Z");

function snapshot(id: string, version: number, used = 10, checkedAt = CHECKED_AT): LimitSnapshot {
  return {
    id,
    limits: {
      plan: "pro",
      windows: [{ scope: "", usedPercent: used, windowSeconds: 18_000, resetsAt: null, limitReached: false }],
      credits: null,
      resetCredits: null,
      extraUsage: null,
      fetchedAt: "2026-10-20T10:00:00.000Z",
    },
    error: "",
    version,
    checkedAt: new Date(checkedAt).toISOString(),
    nextAt: null,
    retryAt: null,
  };
}

test("the live stream only sends topics the viewer may read and revokes them when access changes", async () => {
  const { liveAccess, liveStream, sseEvent } = await import("@/lib/updates/live-stream");
  const loads: SpendScope[] = [];
  const limits = counterFeed("limits", "providers:read", loads);
  const usage = counterFeed("usage", "spend:read", loads);
  const abort = new AbortController();
  let checks = 0;
  const reader = liveStream({
    sessionId: "session-live-1",
    access: liveAccess(["providers:read"], { orgId: "org-a" }),
    topics: ["limits", "usage"],
    signal: abort.signal,
    heartbeatMs: 15,
    accessCheckMs: 0,
    loadSnapshot: async () => SNAPSHOT,
    feeds: { limits, usage },
    checkAccess: async () => {
      checks += 1;
      return checks === 1 ? liveAccess(["providers:read"], { orgId: "org-a" }) : liveAccess(["spend:read"], { userId: "u1" });
    },
  }).getReader();
  const text = await readUntil(reader, (value) => value.includes("event: usage"));
  abort.abort();
  await readUntil(reader, () => false);
  const limitsFull = sseEvent("limits", JSON.stringify({ at: 1, value: 1, scope: "full" }));
  assert.ok(text.includes(limitsFull), text);
  assert.ok(text.indexOf(limitsFull) < text.indexOf('event: limits\ndata: {"revoked":true}'));
  assert.ok(text.includes(sseEvent("usage", JSON.stringify({ at: 1, value: 1, scope: "full" }))));
  assert.equal(text.split("event: usage").length - 1, 1);
  assert.deepEqual(loads, [{ orgId: "org-a" }, { userId: "u1" }]);
});

test("viewers without any topic permission get only status, pings, and no topic loads", async () => {
  const { liveAccess, liveStream } = await import("@/lib/updates/live-stream");
  const loads: SpendScope[] = [];
  const abort = new AbortController();
  const reader = liveStream({
    sessionId: "session-live-2",
    access: liveAccess(["keys:read"]),
    topics: ["limits", "requests", "usage"],
    signal: abort.signal,
    heartbeatMs: 10,
    loadSnapshot: async () => SNAPSHOT,
    feeds: {
      limits: counterFeed("limits", "providers:read", loads),
      requests: counterFeed("requests", "spend:read", loads),
      usage: counterFeed("usage", "spend:read", loads),
    },
  }).getReader();
  const text = await readUntil(reader, (value) => value.includes("event: ping"));
  abort.abort();
  await readUntil(reader, () => false);
  assert.match(text, /event: status/);
  assert.doesNotMatch(text, /event: (limits|requests|usage)/);
  assert.deepEqual(loads, []);
});

test("one feed load serves every subscriber of a scope, changes are pushed once, and idle channels stop", async () => {
  const { notifyLive, subscribeTopic, LIVE_NOTIFY_DELAY_MS } = await import("@/lib/updates/live-topics");
  const loads: SpendScope[] = [];
  const feed = counterFeed("requests", "spend:read", loads);
  const first: string[] = [];
  const second: string[] = [];
  const other: string[] = [];
  const stopFirst = subscribeTopic(feed, { orgId: "org-1" }, (json) => first.push(json));
  const stopSecond = subscribeTopic(feed, { orgId: "org-1" }, (json) => second.push(json));
  const stopOther = subscribeTopic(feed, { orgId: "org-2" }, (json) => other.push(json));
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(loads.length, 2);
  assert.deepEqual(first, [JSON.stringify({ at: 1, value: 1, scope: "full" })]);
  assert.deepEqual(second, first);
  assert.deepEqual(other, first);
  notifyLive("requests");
  await new Promise((resolve) => setTimeout(resolve, LIVE_NOTIFY_DELAY_MS + 30));
  assert.equal(loads.length, 4);
  assert.equal(first.length, 1);
  feed.bump();
  notifyLive("requests");
  await new Promise((resolve) => setTimeout(resolve, LIVE_NOTIFY_DELAY_MS + 30));
  assert.deepEqual(first.slice(1), [JSON.stringify({ at: 2, value: 2 })]);
  assert.deepEqual(second.slice(1), first.slice(1));
  const late: string[] = [];
  const stopLate = subscribeTopic(feed, { orgId: "org-1" }, (json) => late.push(json));
  assert.deepEqual(late, [JSON.stringify({ at: 1, value: 2, scope: "full" })]);
  stopFirst();
  stopSecond();
  stopLate();
  stopOther();
  const settled = loads.length;
  notifyLive("requests");
  await new Promise((resolve) => setTimeout(resolve, LIVE_NOTIFY_DELAY_MS + 30));
  assert.equal(loads.length, settled);
});

test("the limits feed sends changed snapshots by version and removed accounts", async () => {
  const items = new Map<string, LimitSnapshot>([
    ["a", snapshot("a", 1)],
    ["b", snapshot("b", 3)],
  ]);
  const wanted = (call: DbCall) =>
    (call.where as { field?: string; op?: string; args?: [string[]] }[]).find((where) => where.field === "providerId" && where.op === "in")
      ?.args?.[0];
  recordedDb.reset({
    ProviderLimitSnapshot: {
      all: (call: DbCall) => {
        if (selectedFields(call)?.includes("version"))
          return [...items.values()].map((item) => ({ providerId: item.id, version: item.version }));
        return [...items.values()]
          .filter((item) => wanted(call)?.includes(item.id) ?? true)
          .map((item) => ({
            providerId: item.id,
            limits: item.limits,
            resets: null,
            resetsAt: null,
            error: item.error,
            fetchedAt: new Date(),
            checkedAt: new Date(),
            nextAt: new Date(),
            retryAt: null,
            failures: 0,
            loginVersion: 0,
            leaseUntil: null,
            version: item.version,
            provider: { kind: "grok_build", enabled: true },
          }));
      },
    },
  });
  const { LIMITS_FEED } = await import("@/lib/providers/limits-feed");
  const first = await LIMITS_FEED.load({}, null);
  const full = LIMITS_FEED.full(first) as { full: boolean; items: LimitSnapshot[] };
  assert.equal(full.full, true);
  assert.deepEqual(full.items.map((item) => [item.id, item.version]).sort(), [
    ["a", 1],
    ["b", 3],
  ]);
  const reads = () => recordedDb.called("ProviderLimitSnapshot", "all").length;
  const before = reads();
  assert.equal(await LIMITS_FEED.load({}, first), first);
  assert.equal(reads(), before + 1);
  assert.equal(LIMITS_FEED.change(first, first), null);
  items.set("a", snapshot("a", 2, 90));
  items.delete("b");
  const next = await LIMITS_FEED.load({}, first);
  const delta = LIMITS_FEED.change(first, next) as { full: boolean; items: LimitSnapshot[]; removed: string[] };
  assert.equal(delta.full, false);
  assert.deepEqual(
    delta.items.map((item) => [item.id, item.version, item.limits?.windows[0]?.usedPercent]),
    [["a", 2, 90]],
  );
  assert.deepEqual(delta.removed, ["b"]);
});

test("the browser keeps the newest snapshot per account, honours removals, and merges the action seed", async () => {
  const { applyLimitsEvent, mergeLimits, removedSince, withLimitItems } = await import("@/lib/updates/live-events");
  const full = applyLimitsEvent(null, { at: CHECKED_AT + 100, full: true, items: [snapshot("a", 2), snapshot("b", 1)], removed: [] });
  assert.deepEqual(Object.keys(full?.items ?? {}).sort(), ["a", "b"]);
  const stale = applyLimitsEvent(full, { at: CHECKED_AT + 110, full: false, items: [snapshot("a", 1, 99)], removed: [] });
  assert.equal(stale?.items.a?.version, 2);
  const moved = applyLimitsEvent(stale, { at: CHECKED_AT + 120, full: false, items: [snapshot("a", 3, 50)], removed: ["b"] });
  assert.equal(moved?.items.a?.limits?.windows[0]?.usedPercent, 50);
  assert.equal(moved?.items.b, undefined);
  assert.equal(moved?.removed.b, CHECKED_AT + 120);
  const reconnected = applyLimitsEvent(moved, { at: CHECKED_AT + 130, full: true, items: [snapshot("a", 2)], removed: [] });
  assert.equal(reconnected?.items.a?.version, 3);
  assert.equal(applyLimitsEvent(moved, { nonsense: true }), moved);
  assert.equal(applyLimitsEvent(moved, { at: CHECKED_AT + 140, full: false, items: [{ id: "x" }, null], removed: [7] })?.items.x, undefined);

  const seed = { at: CHECKED_AT + 115, items: [snapshot("a", 2), snapshot("b", 1), snapshot("c", 4)] };
  const merged = mergeLimits(seed, moved);
  assert.equal(merged.a?.version, 3);
  assert.equal(merged.b, undefined);
  assert.equal(merged.c?.version, 4);
  assert.equal(mergeLimits({ ...seed, at: CHECKED_AT + 125 }, moved).b?.version, 1);
  assert.deepEqual(Object.keys(mergeLimits(null, null)), []);
  assert.deepEqual(removedSince(seed, moved), ["b"]);
  assert.deepEqual(removedSince({ ...seed, at: CHECKED_AT + 125 }, moved), []);
  assert.deepEqual(removedSince(null, null), []);
  const refreshed = withLimitItems(seed, [snapshot("c", 5, 1), snapshot("a", 1)]);
  assert.deepEqual(
    refreshed.items.map((item) => [item.id, item.version]),
    [
      ["a", 2],
      ["b", 1],
      ["c", 5],
    ],
  );
});

test("a refresh result checked after a removal shows the account again and an older one stays hidden", async () => {
  const { applyLimitsEvent, mergeLimits, removedSince, withLimitItems } = await import("@/lib/updates/live-events");
  const full = applyLimitsEvent(null, {
    at: CHECKED_AT + 100,
    full: true,
    items: [snapshot("a", 1), snapshot("b", 1)],
    removed: [],
  });
  const expired = applyLimitsEvent(full, { at: CHECKED_AT + 200, full: false, items: [], removed: ["b"] });
  const seed = { at: CHECKED_AT + 50, items: [snapshot("a", 1), snapshot("b", 1)] };
  assert.equal(mergeLimits(seed, expired).b, undefined);
  assert.deepEqual(removedSince(seed, expired), ["b"]);

  const signedInAgain = withLimitItems(seed, [snapshot("b", 2, 40, CHECKED_AT + 300)]);
  assert.equal(mergeLimits(signedInAgain, expired).b?.version, 2);
  assert.deepEqual(removedSince(signedInAgain, expired), []);

  const notFetchedAgain = withLimitItems(seed, [snapshot("b", 2, 40, CHECKED_AT + 150)]);
  assert.equal(mergeLimits(notFetchedAgain, expired).b, undefined);
  assert.deepEqual(removedSince(notFetchedAgain, expired), ["b"]);

  const neverChecked = withLimitItems(seed, [{ ...snapshot("b", 2), checkedAt: null }]);
  assert.equal(mergeLimits(neverChecked, expired).b, undefined);

  const announced = applyLimitsEvent(expired, {
    at: CHECKED_AT + 400,
    full: false,
    items: [snapshot("b", 2, 40, CHECKED_AT + 300)],
    removed: [],
  });
  assert.equal(mergeLimits(seed, announced).b?.version, 2);
  assert.deepEqual(removedSince(seed, announced), []);
});

test("a snapshot list replaces the seed without undoing newer results or reviving accounts", async () => {
  const { withLimitItems, withLimitList } = await import("@/lib/updates/live-events");
  const versions = (list: { items: LimitSnapshot[] }) => list.items.map((item) => [item.id, item.version]);
  const seed = { at: CHECKED_AT + 100, items: [snapshot("a", 2), snapshot("b", 1), snapshot("gone", 1)] };

  const rowRefreshed = withLimitItems(seed, [snapshot("a", 5, 70, CHECKED_AT + 300)]);
  const answer = {
    at: CHECKED_AT + 200,
    items: [snapshot("a", 3, 30), snapshot("b", 2, 20), snapshot("c", 1)],
    extra: true,
  };
  assert.deepEqual(withLimitList(rowRefreshed, answer), {
    at: CHECKED_AT + 200,
    items: [snapshot("a", 5, 70, CHECKED_AT + 300), snapshot("b", 2, 20), snapshot("c", 1)],
  });

  const sameVersion = withLimitList(seed, { at: CHECKED_AT + 200, items: [snapshot("a", 2, 55)] });
  assert.equal(sameVersion.items[0]?.limits?.windows[0]?.usedPercent, 55);

  const added = withLimitItems(seed, [snapshot("new", 1, 5, CHECKED_AT + 300)]);
  assert.deepEqual(versions(withLimitList(added, { at: CHECKED_AT + 200, items: [snapshot("a", 2)] })), [
    ["a", 2],
    ["new", 1],
  ]);

  const current = { at: CHECKED_AT + 500, items: [snapshot("a", 4)] };
  assert.equal(withLimitList(current, { at: CHECKED_AT + 200, items: [snapshot("a", 3), snapshot("b", 9)] }), current);
});

test("topic lists, live URLs, and other topic payloads are parsed strictly", async () => {
  const { applyLiveEvent, liveUrl, newestOf, parseLiveTopics, usageTodayOf } = await import("@/lib/updates/live-events");
  assert.deepEqual(parseLiveTopics("usage, limits,limits,secrets"), ["limits", "usage"]);
  assert.deepEqual(parseLiveTopics(null), []);
  assert.equal(liveUrl("/internal-api/live", []), "/internal-api/live");
  assert.equal(liveUrl("/internal-api/live", ["usage", "limits"]), "/internal-api/live?topics=limits,usage");
  const today = { at: 5, day: "2026-10-20", spend: 1.5, requests: 3, errors: 1, tokens: 900 };
  assert.deepEqual(usageTodayOf(today), today);
  assert.equal(usageTodayOf({ ...today, spend: "1.5" }), null);
  assert.deepEqual(applyLiveEvent("usage", null, today), today);
  assert.equal(applyLiveEvent("usage", today, { revoked: true }), null);
  assert.deepEqual(applyLiveEvent("requests", null, { at: 9, requestId: "r1", requestAt: "x", auditId: null }), {
    at: 9,
    requestId: "r1",
    requestAt: "x",
    auditId: null,
    auditAt: null,
  });
  assert.equal(newestOf(today, { ...today, at: 4, requests: 1 }), today);
  assert.equal(newestOf(today, { ...today, at: 6, requests: 4 })?.requests, 4);
});

test("the browser store only keeps topics someone watches and tells the connection when the set changes", async () => {
  const { liveTopicValue, onWantedLiveTopics, receiveLiveEvent, wantedLiveTopics, watchLiveTopic } = await import("@/lib/updates/live-client");
  let changes = 0;
  let notified = 0;
  const stopTopics = onWantedLiveTopics(() => {
    changes += 1;
  });
  receiveLiveEvent("usage", { at: 1, day: "2026-10-20", spend: 0, requests: 1, errors: 0, tokens: 0 });
  assert.equal(liveTopicValue("usage"), null);
  const stopA = watchLiveTopic("usage", () => {
    notified += 1;
  });
  const stopB = watchLiveTopic("usage", () => undefined);
  assert.deepEqual(wantedLiveTopics(), ["usage"]);
  assert.equal(changes, 1);
  receiveLiveEvent("usage", { at: 2, day: "2026-10-20", spend: 0, requests: 2, errors: 0, tokens: 0 });
  assert.equal(liveTopicValue("usage")?.requests, 2);
  assert.equal(notified, 1);
  stopA();
  assert.equal(changes, 1);
  stopB();
  assert.equal(changes, 2);
  assert.deepEqual(wantedLiveTopics(), []);
  assert.equal(liveTopicValue("usage"), null);
  stopTopics();
});

test("the web stream waits for the current workspace at hydration and again after each reconnect", async () => {
  const { watchAccess } = await import("@/lib/auth/access-watch");
  const { liveTopicValue, watchLiveTopic } = await import("@/lib/updates/live-client");
  const { listenToLiveSource } = await import("@/lib/updates/live-source");
  const events: string[] = [];
  const track = (name: string) => () => {
    events.push(name);
  };
  onTestFinished(watchAccess({ key: "viewer", check: async () => ({ key: "viewer" }), reload: track("reload") }));
  onTestFinished(watchLiveTopic("usage", track("usage")));
  function connect(companyId: string | null) {
    const source = new EventTarget();
    onTestFinished(
      listenToLiveSource(source, {
        access: "viewer",
        companyId,
        scopeChanged: track("refresh"),
        open: track("open"),
        status: track("status"),
        expired: track("expired"),
        restart: track("restart"),
        error: track("error"),
      }),
    );
    return (type: string, value: unknown = {}) => source.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
  }
  const usage = { at: 2, day: "2026-10-20", spend: 0, requests: 2, errors: 0, tokens: 0 };
  const company = { key: "viewer", companyId: "acme" };
  const platform = { key: "viewer", companyId: null };
  const stale = connect(null);
  stale("status", { ...SNAPSHOT, canRead: false, canManage: false });
  stale("ping", Date.now());
  stale("usage", usage);
  stale("access", company);
  stale("access", platform);
  stale("usage", usage);
  assert.deepEqual(events, ["refresh"]);
  assert.equal(liveTopicValue("usage"), null);

  const current = connect("acme");
  current("access", company);
  current("usage", usage);
  assert.equal(liveTopicValue("usage")?.requests, 2);
  current("error");
  current("open");
  current("usage", { ...usage, at: 3, requests: 3 });
  current("access", platform);
  current("usage", { ...usage, at: 4, requests: 4 });
  assert.equal(liveTopicValue("usage")?.requests, 2);
  assert.deepEqual(events, ["refresh", "open", "open", "usage", "error", "refresh"]);

  events.length = 0;
  for (const payload of [{ key: "viewer" }, { key: "viewer", companyId: 1 }, { ...platform, key: "other" }]) {
    const invalid = connect(null);
    invalid("access", payload);
    invalid("access", platform);
    invalid("usage", { ...usage, at: 5, requests: 5 });
  }
  assert.deepEqual(events, ["expired", "expired", "reload", "expired"]);
  assert.equal(liveTopicValue("usage")?.requests, 2);
});

test("switching workspace drops live snapshots and ignores every event from a detached source", async () => {
  const { clearLiveScope, liveTopicValue, liveDiagnostics, watchLiveTopic, wantedLiveTopics } = await import("@/lib/updates/live-client");
  const { listenToLiveSource } = await import("@/lib/updates/live-source");
  const source = new EventTarget();
  const notices: string[] = [];
  const track = (name: string) => () => {
    notices.push(name);
  };
  const stopUsage = watchLiveTopic("usage", track("usage"));
  const stopLimits = watchLiveTopic("limits", track("limits"));
  const detach = listenToLiveSource(source, {
    access: "viewer",
    companyId: null,
    scopeChanged: track("refresh"),
    open: track("open"),
    status: track("status"),
    expired: track("expired"),
    restart: track("restart"),
    error: track("error"),
  });
  const data = JSON.stringify({ at: 2, day: "2026-10-20", spend: 0, requests: 2, errors: 0, tokens: 0 });
  try {
    source.dispatchEvent(new MessageEvent("access", { data: JSON.stringify({ key: "viewer", companyId: null }) }));
    source.dispatchEvent(new MessageEvent("usage", { data }));
    assert.equal(liveTopicValue("usage")?.requests, 2);
    assert.deepEqual(notices, ["open", "open", "usage"]);
    detach();
    clearLiveScope();
    assert.equal(liveTopicValue("usage"), null);
    assert.equal(liveDiagnostics().lastUsageAt, null);
    assert.deepEqual(wantedLiveTopics(), ["limits", "usage"]);
    for (const type of ["usage", "status", "access", "ping", "expired", "restart", "error"]) {
      source.dispatchEvent(new MessageEvent(type, { data }));
    }
    assert.equal(liveTopicValue("usage"), null);
    assert.deepEqual(notices, ["open", "open", "usage", "usage"]);
  } finally {
    detach();
    stopUsage();
    stopLimits();
  }
});

test("a failed permission recheck closes the live stream instead of retaining previous grants", async () => {
  const { liveAccess, liveStream } = await import("@/lib/updates/live-stream");
  const abort = new AbortController();
  let checks = 0;
  const reader = liveStream({
    sessionId: "session-recheck",
    access: liveAccess(["spend:read"]),
    signal: abort.signal,
    heartbeatMs: 5,
    accessCheckMs: 0,
    loadSnapshot: async () => SNAPSHOT,
    checkAccess: async () => {
      checks++;
      throw new Error("unavailable");
    },
  }).getReader();
  try {
    const text = await readUntil(reader, (value) => value.split("event: ping").length > 2);
    assert.match(text, /event: ping/);
    assert.equal(checks, 1);
    assert.equal((await reader.read()).done, true);
  } finally {
    abort.abort();
  }
});

test("the live diagnostic requires valid usage followed by a heartbeat and releases the subscription", async () => {
  const { testLiveUpdates, receiveLiveHeartbeat, receiveLiveEvent, wantedLiveTopics } = await import("@/lib/updates/live-client");
  jest.useFakeTimers({ toFake: ["setTimeout"] });
  onTestFinished(() => jest.useRealTimers());
  const results: string[] = [];
  const finish = (result: string) => results.push(result);
  const cleanup = testLiveUpdates(true, finish);
  assert.deepEqual(wantedLiveTopics(), ["usage"]);
  receiveLiveEvent("usage", { at: 1 });
  receiveLiveHeartbeat();
  assert.deepEqual(results, []);
  receiveLiveEvent("usage", { at: 2, day: "2026-11-20", requests: 0, spend: 0, errors: 0, tokens: 0 });
  assert.deepEqual(results, []);
  receiveLiveHeartbeat();
  assert.deepEqual(results, ["ok"]);
  assert.deepEqual(wantedLiveTopics(), []);
  testLiveUpdates(true, finish);
  cleanup();
  assert.deepEqual(wantedLiveTopics(), ["usage"]);
  receiveLiveHeartbeat();
  jest.advanceTimersByTime(35_000);
  testLiveUpdates(true, finish);
  jest.advanceTimersByTime(35_000);
  testLiveUpdates(false, finish);
  assert.deepEqual(wantedLiveTopics(), []);
  receiveLiveHeartbeat();
  const cancel = testLiveUpdates(true, finish);
  cancel();
  jest.advanceTimersByTime(35_000);
  assert.deepEqual(results, ["ok", "missingUsage", "timeout", "heartbeatOnly"]);
  assert.deepEqual(wantedLiveTopics(), []);
});

test("live diagnostics count only dropped connections, time valid updates and keep fallback polls separate", async () => {
  const {
    liveDiagnostics,
    liveLink,
    receiveLiveEvent,
    receiveLiveHeartbeat,
    recordFallbackPoll,
    serverLiveDiagnostics,
    setLiveLink,
    watchLiveLink,
    watchLiveTopic,
  } = await import("@/lib/updates/live-client");
  const now = Date.parse("2026-11-20T12:00:00Z");
  spyDuringTest(Date, "now").mockImplementation(() => now);
  const initial = liveDiagnostics();
  let notices = 0;
  const stop = watchLiveLink(() => notices++);
  setLiveLink("connecting");
  setLiveLink("lost");
  assert.equal(liveDiagnostics().disconnects, initial.disconnects);
  setLiveLink("open");
  const open = liveDiagnostics();
  setLiveLink("open");
  assert.equal(liveDiagnostics(), open);
  setLiveLink("lost");
  setLiveLink("lost");
  assert.equal(liveDiagnostics().disconnects, initial.disconnects + 1);
  assert.equal(liveDiagnostics().lastDisconnectAt, now);
  recordFallbackPoll("version");
  assert.equal(liveDiagnostics().lastVersionPollAt, now);
  assert.equal(liveDiagnostics().lastOverviewPollAt, null);
  recordFallbackPoll("overview");
  setLiveLink("open");
  assert.equal(liveDiagnostics().lastOverviewPollAt, now);
  receiveLiveHeartbeat(now - 135);
  assert.equal(liveDiagnostics().lastHeartbeatAt, now);
  assert.equal(liveDiagnostics().heartbeatDelayMs, 135);
  receiveLiveHeartbeat(now + 100);
  assert.equal(liveDiagnostics().heartbeatDelayMs, null);
  const stopUsage = watchLiveTopic("usage", () => undefined);
  const before = liveDiagnostics();
  receiveLiveEvent("usage", { at: 1 });
  assert.equal(liveDiagnostics(), before);
  receiveLiveEvent("usage", { at: 2, day: "2026-11-20", spend: 0, requests: 1, errors: 0, tokens: 0 });
  stopUsage();
  assert.equal(liveDiagnostics().lastUsageAt, now);
  assert.equal(serverLiveDiagnostics().lastUsageAt, null);
  assert.ok(notices > 0);
  stop();
  const stopped = notices;
  setLiveLink("unsupported");
  assert.equal(liveLink(), "unsupported");
  assert.equal(notices, stopped);
  setLiveLink("connecting");
});

test("live events completing during reauthorization stay within the confirmed scope", async () => {
  const { liveAccess, liveStream } = await import("@/lib/updates/live-stream");
  for (const keep of [true, false]) {
    const scope = { orgId: "pending-check" };
    const grant = liveAccess(["spend:read"], scope);
    const batch = Promise.withResolvers<Counter>();
    const feed = { ...counterFeed("usage", "spend:read", []), load: () => batch.promise };
    let checks = 0;
    const reader = liveStream({
      sessionId: "session-pending",
      access: grant,
      topics: ["usage"],
      signal: new AbortController().signal,
      heartbeatMs: 20,
      accessCheckMs: 0,
      loadSnapshot: async () => SNAPSHOT,
      feeds: { usage: feed },
      checkAccess: async () => {
        if (++checks > 1) return null;
        batch.resolve({ state: 42 });
        await new Promise<void>((resolve) => queueMicrotask(resolve));
        return keep ? grant : liveAccess([], scope);
      },
    }).getReader();
    const text = await readUntil(reader, () => false);
    assert.equal(text.includes('"value":42'), keep);
    assert.equal(text.includes('"revoked":true'), !keep);
    assert.match(text, /event: expired/);
  }
});
