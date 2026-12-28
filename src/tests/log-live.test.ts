import "./support/recorded-db";
import { recordedFilter, rowMatches } from "./support/recorded-where";
import assert from "node:assert/strict";
import { test } from "bun:test";
import {
  activityMatches,
  liveKeyUsageOf,
  liveOutputOf,
  liveRowsOf,
  liveRunningOf,
  liveSince,
  LOG_LIVE_BACKFILL_MS,
  logLiveUrl,
  mergeLiveRows,
  projectLiveOutput,
  retainLiveBuffer,
  runningMatches,
  usageRatio,
} from "@/lib/gateway/request-logs/log-live";
import { parseLogFilters } from "@/lib/gateway/request-logs/request-log-query";
import type { Principal, RequestTrace } from "@/types/gateway";
import type { KeyBudgetUsage, LiveOutput, RequestActivity, RequestLogRow, RunningRequest } from "@/types/logs";
import type { SpendScope } from "@/types/structure";

const NOW = Date.parse("2026-11-25T12:00:00.000Z");

function row(id: string, createdAt: string, extra: Partial<RequestLogRow> = {}): RequestLogRow {
  return {
    id,
    createdAt,
    model: "claude-sonnet-5-5",
    requestedModel: "claude-sonnet-5-5",
    endpoint: "/v1/messages",
    stream: true,
    status: 200,
    outcome: "success",
    latencyMs: 1200,
    keyId: "key-a",
    keyLabel: "Agent key",
    userId: "user-a",
    userLabel: "ada",
    memberId: "",
    memberLabel: "",
    teamId: "",
    orgId: "org-a",
    projectId: "",
    promptTokens: 10,
    completionTokens: 20,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    cost: 0.01,
    piiMode: "",
    piiInput: [],
    piiOutput: [],
    guardInput: [],
    guardOutput: [],
    labels: [],
    hasContent: true,
    contentSkip: "",
    system: "",
    sessionId: "sess-1",
    agent: "claude_code",
    ...extra,
  };
}

function activity(kind: RequestActivity["kind"], extra: Partial<RequestActivity> = {}): RequestActivity {
  return { kind, orgId: "org-a", userId: "user-a", keyId: "key-a", sessionId: "sess-1", ...extra };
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

function eventsOf(text: string, name: string): unknown[] {
  return text
    .split("\n\n")
    .filter((block) => block.startsWith(`event: ${name}\n`))
    .map((block) => JSON.parse(block.slice(block.indexOf("data: ") + 6)));
}

test("liveSince clamps the resume point to the backfill window", () => {
  assert.equal(liveSince(null, NOW), NOW);
  assert.equal(liveSince("not a date", NOW), NOW);
  assert.equal(liveSince(new Date(NOW - 60_000).toISOString(), NOW), NOW - 60_000);
  assert.equal(liveSince(new Date(NOW - 3_600_000).toISOString(), NOW), NOW - LOG_LIVE_BACKFILL_MS);
  assert.equal(liveSince(new Date(NOW + 60_000).toISOString(), NOW), NOW);
});

test("logLiveUrl carries the log filters and the resume point", () => {
  const url = logLiveUrl(parseLogFilters({ keyId: "key-a", session: "sess 1" }), "2026-11-25T12:00:00.000Z");
  const parsed = new URL(url, "https://hub.example");
  assert.equal(parsed.pathname, "/internal-api/logs/live");
  assert.equal(parsed.searchParams.get("keyId"), "key-a");
  assert.equal(parsed.searchParams.get("session"), "sess 1");
  assert.equal(parsed.searchParams.get("since"), "2026-11-25T12:00:00.000Z");
  assert.equal(logLiveUrl(parseLogFilters({}), null), "/internal-api/logs/live");
});

test("activityMatches keeps the viewer's spend scope and the page filters", () => {
  const none = parseLogFilters({});
  assert.equal(activityMatches(none, {}, activity("row")), true);
  assert.equal(activityMatches(none, { orgId: "org-b" }, activity("row")), false);
  assert.equal(activityMatches(none, { userId: "user-b" }, activity("row")), false);
  assert.equal(activityMatches(parseLogFilters({ keyId: "key-b" }), {}, activity("row")), false);
  assert.equal(activityMatches(parseLogFilters({ session: "sess-2" }), {}, activity("row")), false);
  assert.equal(activityMatches(parseLogFilters({ session: "sess-1", keyId: "key-a" }), { orgId: "org-a" }, activity("row")), true);
});

test("runningMatches hides running requests when a filter needs a finished result", () => {
  const entry = { ...activity("start"), model: "claude-sonnet-5-5", endpoint: "/v1/messages" };
  assert.equal(runningMatches(parseLogFilters({}), {}, entry), true);
  assert.equal(runningMatches(parseLogFilters({ status: "500" }), {}, entry), false);
  assert.equal(runningMatches(parseLogFilters({ pii: "1" }), {}, entry), false);
  assert.equal(runningMatches(parseLogFilters({ to: "2026-11-24" }), {}, entry), false);
  assert.equal(runningMatches(parseLogFilters({ model: "gpt-5" }), {}, entry), false);
  assert.equal(runningMatches(parseLogFilters({ endpoint: "messages" }), {}, entry), true);
  assert.equal(runningMatches(parseLogFilters({}), { orgId: "org-b" }, entry), false);
});

test("mergeLiveRows inserts only new rows, newest first, within the page size", () => {
  const current = [row("b", "2026-11-25T11:59:00.000Z"), row("a", "2026-11-25T11:58:00.000Z")];
  const same = mergeLiveRows(current, [row("b", "2026-11-25T11:59:00.000Z")], 50);
  assert.equal(same.added, 0);
  assert.equal(same.rows, current);
  const next = mergeLiveRows(
    current,
    [row("c", "2026-11-25T12:00:00.000Z"), row("c", "2026-11-25T12:00:00.000Z"), row("b", "2026-11-25T11:59:00.000Z")],
    2,
  );
  assert.equal(next.added, 1);
  assert.deepEqual(
    next.rows.map((item) => item.id),
    ["c", "b"],
  );
});

test("live log payload parsers drop malformed parts", () => {
  assert.equal(liveRowsOf({ rows: "nope" }), null);
  const rows = liveRowsOf({ rows: [row("a", "2026-11-25T12:00:00.000Z"), { id: 3 }], more: true });
  assert.deepEqual(
    rows?.rows.map((item) => item.id),
    ["a"],
  );
  assert.equal(rows?.more, true);
  const running = liveRunningOf({
    at: NOW,
    items: [{ id: "r1", startedAt: "2026-11-25T11:59:50.000Z", model: "m", endpoint: "/v1/chat/completions" }, { id: "r2" }],
  });
  assert.deepEqual(
    running?.items.map((item) => item.id),
    ["r1"],
  );
  assert.equal(running?.items[0]?.stream, false);
  assert.equal(running?.items[0]?.output, "none");
  assert.equal(running?.items[0]?.sessionId, "");
  const flagged = liveRunningOf({
    at: NOW,
    items: [
      { id: "r1", startedAt: "2026-11-25T11:59:50.000Z", output: "live" },
      { id: "r2", startedAt: "2026-11-25T11:59:50.000Z", output: "withheld" },
      { id: "r3", startedAt: "2026-11-25T11:59:50.000Z", output: "nope" },
    ],
  });
  assert.deepEqual(
    flagged?.items.map((item) => item.output),
    ["live", "withheld", "none"],
  );
  assert.equal(liveRunningOf({ items: [] }), null);
  const output = liveOutputOf({
    id: "run-1",
    clipped: true,
    entries: [
      { role: "assistant", kind: "text", text: "Hi" },
      { role: "assistant", kind: "tool_call", name: "lookup", callId: "call_1", text: "{}" },
      { role: "assistant", kind: "nope", text: "drop" },
    ],
  });
  assert.equal(output?.clipped, true);
  assert.deepEqual(output?.entries, [
    { role: "assistant", kind: "text", text: "Hi" },
    { role: "assistant", kind: "tool_call", name: "lookup", callId: "call_1", text: "{}" },
  ]);
  assert.equal(liveOutputOf({ id: "run-1", entries: [{ kind: "text" }] }), null);
  assert.equal(liveOutputOf({ entries: [] }), null);
  assert.deepEqual(liveKeyUsageOf({ at: NOW, usage: null }), { at: NOW, usage: null });
  assert.equal(liveKeyUsageOf({ at: NOW, usage: { keyId: "k", spend: "1" } })?.usage, null);
});

test("usageRatio counts boosts into the cap and has no ratio without a cap", () => {
  const usage: KeyBudgetUsage = {
    keyId: "k",
    label: "k",
    spend: 4,
    maxBudget: 5,
    boost: 0,
    budgetDuration: "",
    resetsAt: null,
  };
  assert.equal(usageRatio(usage), 0.8);
  assert.equal(usageRatio({ ...usage, boost: 3 }), 0.5);
  assert.equal(usageRatio({ ...usage, maxBudget: 0 }), null);
});

test("request activity tracks a running request until its log row is written", async () => {
  const { announceRequestLog, finishRequest, runningEntries, trackRequest, watchRequestActivity } =
    await import("@/lib/gateway/request-logs/request-activity");
  const seen: RequestActivity[] = [];
  const stop = watchRequestActivity((item) => seen.push(item));
  const trace = { endpoint: "/v1/messages" } as RequestTrace;
  const principal = {
    orgId: "org-a",
    userId: "user-a",
    key: { token_id: "key-a" },
    client: { session: "sess-1", agent: "claude_code" },
    trace,
  } as unknown as Principal;
  try {
    trackRequest(principal, { model: "claude-sonnet-5-5", stream: true }, NOW);
    trackRequest(principal, { model: "claude-sonnet-5-5", stream: true }, NOW);
    const running = runningEntries(NOW + 1_000).filter((entry) => entry.sessionId === "sess-1");
    assert.equal(running.length, 1);
    assert.equal(running[0]?.keyId, "key-a");
    assert.equal(running[0]?.stream, true);
    announceRequestLog({ orgId: "org-a", userId: "user-a", keyId: "key-a", sessionId: "sess-1" }, trace);
    finishRequest(trace);
    assert.equal(runningEntries(NOW + 2_000).filter((entry) => entry.sessionId === "sess-1").length, 0);
    assert.deepEqual(
      seen.filter((item) => item.sessionId === "sess-1").map((item) => item.kind),
      ["start", "row"],
    );
    const stale = { endpoint: "/v1/chat/completions" } as RequestTrace;
    trackRequest({ ...principal, client: { session: "sess-stale", agent: "" }, trace: stale }, { model: "m", stream: false }, NOW);
    assert.equal(runningEntries(NOW + 31 * 60_000).filter((entry) => entry.sessionId === "sess-stale").length, 0);
  } finally {
    stop();
  }
});

test("logStream sends running requests, new rows, and key budget for its filters only", async () => {
  const { liveAccess } = await import("@/lib/updates/live-stream");
  const { logStream } = await import("@/lib/gateway/request-logs/log-stream");
  const abort = new AbortController();
  const scope: SpendScope = { orgId: "org-a" };
  const filters = parseLogFilters({ keyId: "key-a", session: "sess-1" });
  const written: RequestLogRow[] = [row("old", "2026-11-25T11:59:58.000Z")];
  const afterCalls: number[] = [];
  let emit: (item: RequestActivity) => void = () => {};
  let spend = 1;
  const reader = logStream({
    sessionId: "session-logs-1",
    webAccessKey: "viewer",
    scope,
    filters,
    sinceMs: NOW,
    signal: abort.signal,
    pollMs: 60_000,
    heartbeatMs: 60_000,
    notifyMs: 0,
    checkAccess: async () => liveAccess(["spend:read"], scope, "viewer"),
    sources: {
      async loadRows(requested, requestedScope, afterMs) {
        assert.equal(requested.keyId, "key-a");
        assert.deepEqual(requestedScope, scope);
        afterCalls.push(afterMs);
        const rows = written.filter((item) => Date.parse(item.createdAt) > afterMs).reverse();
        return { rows, newestMs: rows[0] ? Date.parse(rows[0].createdAt) : null, full: false };
      },
      async loadKey(_scope, keyId) {
        return { keyId, label: "Agent key", spend, maxBudget: 5, boost: 0, budgetDuration: "30d", resetsAt: null };
      },
      running: () => [
        {
          id: "run-1",
          startedAt: "2026-11-25T11:59:59.000Z",
          startedMs: NOW - 1_000,
          model: "claude-sonnet-5-5",
          endpoint: "/v1/messages",
          stream: true,
          keyId: "key-a",
          agent: "claude_code",
          orgId: "org-a",
          userId: "user-a",
          sessionId: "sess-1",
          output: "none",
        },
        {
          id: "run-other",
          startedAt: "2026-11-25T11:59:59.000Z",
          startedMs: NOW - 1_000,
          model: "claude-sonnet-5-5",
          endpoint: "/v1/messages",
          stream: true,
          keyId: "key-b",
          agent: "",
          orgId: "org-a",
          userId: "user-a",
          sessionId: "sess-1",
          output: "none",
        },
      ],
      watch(listener) {
        emit = listener;
        return () => {
          emit = () => {};
        };
      },
    },
  }).getReader();
  try {
    const first = await readUntil(reader, (text) => text.includes("event: key"));
    assert.deepEqual(eventsOf(first, "access"), [{ key: "viewer", companyId: "org-a" }]);
    assert.ok(first.indexOf("event: access") < first.indexOf("event: rows"));
    assert.equal(afterCalls[0], NOW - 5_000);
    const [rowsEvent] = eventsOf(first, "rows") as { rows: RequestLogRow[] }[];
    assert.deepEqual(
      rowsEvent?.rows.map((item) => item.id),
      ["old"],
    );
    const [running] = eventsOf(first, "running") as { items: { id: string; orgId?: string }[] }[];
    assert.deepEqual(
      running?.items.map((item) => item.id),
      ["run-1"],
    );
    assert.equal(running?.items[0]?.orgId, undefined);
    const [key] = eventsOf(first, "key") as { usage: KeyBudgetUsage }[];
    assert.equal(key?.usage.spend, 1);

    emit(activity("row", { orgId: "org-b" }));
    emit(activity("row", { keyId: "key-b" }));
    written.push(row("new", "2026-11-25T12:00:01.000Z"));
    spend = 2;
    emit(activity("row"));
    const second = await readUntil(reader, (text) => text.includes("event: key"));
    const [fresh] = eventsOf(second, "rows") as { rows: RequestLogRow[] }[];
    assert.deepEqual(
      fresh?.rows.map((item) => item.id),
      ["new"],
    );
    assert.equal((eventsOf(second, "key")[0] as { usage: KeyBudgetUsage }).usage.spend, 2);
    assert.equal(eventsOf(second, "running").length, 0);
  } finally {
    abort.abort();
    await reader.cancel().catch(() => undefined);
  }
});

function runningItem(id: string, output: RunningRequest["output"]): RunningRequest {
  return {
    id,
    startedAt: "2026-11-25T11:59:50.000Z",
    model: "m",
    endpoint: "/v1/chat/completions",
    stream: true,
    keyId: "",
    userId: "",
    agent: "",
    sessionId: "sess-live",
    output,
  };
}

test("live output is shown only for running requests the viewer may read", () => {
  const visible: LiveOutput = { entries: [{ role: "assistant", kind: "text", text: "VISIBLE_REPLY_ALPHA" }], clipped: false };
  const secret: LiveOutput = { entries: [{ role: "assistant", kind: "text", text: "OTHER_ORG_SECRET" }], clipped: false };
  const running = [runningItem("a", "live"), runningItem("b", "withheld"), runningItem("c", "none")];
  const buffer = { a: visible, b: secret, c: visible, gone: secret };
  assert.deepEqual(projectLiveOutput(buffer, running), { a: visible });
  assert.deepEqual(retainLiveBuffer(buffer, running), { a: visible });
  const kept = { a: visible };
  assert.equal(retainLiveBuffer(kept, running), kept);
});

test("noteStreamOutput keeps the first snapshot and skips another inside the gap", async () => {
  const { finishRequest, noteStreamOutput, runningEntries, trackRequest, watchRequestOutput } =
    await import("@/lib/gateway/request-logs/request-activity");
  const trace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const sessionId = "sess-note-pace";
  let notes = 0;
  const stop = watchRequestOutput((entry) => {
    if (entry.sessionId === sessionId) notes += 1;
  });
  const pace = { at: 0 };
  const body = (text: string) => ({ choices: [{ message: { role: "assistant", content: text } }] });
  try {
    trackRequest(
      {
        orgId: "org-note",
        userId: "user-note",
        key: { token_id: "key-note" },
        client: { session: sessionId, agent: "" },
        trace,
      } as unknown as Principal,
      { model: "m", stream: true },
      Date.now(),
    );
    noteStreamOutput(trace, body("Hi"), pace);
    noteStreamOutput(trace, body("Hi there"), pace);
    assert.equal(notes, 1);
    assert.equal(runningEntries().find((entry) => entry.sessionId === sessionId)?.live?.entries[0]?.text, "Hi");
    noteStreamOutput(trace, body("Hi there"), pace, true);
    assert.equal(notes, 2);
    assert.equal(runningEntries().find((entry) => entry.sessionId === sessionId)?.live?.entries[0]?.text, "Hi there");
  } finally {
    stop();
    finishRequest(trace);
  }
});

test("noteRequestOutput stays empty until a snapshot has text", async () => {
  const { finishRequest, noteRequestOutput, runningEntries, trackRequest, watchRequestOutput } =
    await import("@/lib/gateway/request-logs/request-activity");
  const trace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const sessionId = "sess-note-output";
  let notes = 0;
  const stop = watchRequestOutput((entry) => {
    if (entry.sessionId === sessionId) notes += 1;
  });
  try {
    trackRequest(
      {
        orgId: "org-note",
        userId: "user-note",
        key: { token_id: "key-note" },
        client: { session: sessionId, agent: "" },
        trace,
      } as unknown as Principal,
      { model: "m", stream: true },
      Date.now(),
    );
    const before = runningEntries().find((entry) => entry.sessionId === sessionId);
    assert.equal(before?.output, "none");
    assert.equal(before?.live ?? null, null);
    noteRequestOutput(trace, { choices: [{ message: { role: "assistant", content: "" } }] });
    noteRequestOutput(undefined, { choices: [{ message: { content: "Hi" } }] });
    assert.equal(notes, 0);
    noteRequestOutput(trace, { choices: [{ message: { role: "assistant", content: "Hi" } }] });
    noteRequestOutput(trace, { choices: [{ message: { role: "assistant", content: "Hi" } }] });
    assert.equal(notes, 1);
    const noted = runningEntries().find((entry) => entry.sessionId === sessionId);
    assert.equal(noted?.output, "live");
    assert.equal(noted?.live?.entries[0]?.text, "Hi");
    noteRequestOutput(trace, { choices: [{ message: { role: "assistant", content: "Hi there" } }] });
    assert.equal(notes, 2);
    assert.equal(runningEntries().find((entry) => entry.sessionId === sessionId)?.live?.entries[0]?.text, "Hi there");
  } finally {
    stop();
    finishRequest(trace);
  }
});

test("live output honors content logging opt-outs and masks PII entities", async () => {
  const { finishRequest, noteRequestOutput, runningEntries, setRequestLivePolicy, trackRequest } =
    await import("@/lib/gateway/request-logs/request-activity");
  const keyOffTrace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const systemTrace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const maskedTrace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const blockedTrace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const base = {
    orgId: "org-privacy",
    userId: "user-privacy",
    key: { token_id: "key-privacy", log_content: true },
    client: { session: "sess-privacy", agent: "" },
  };
  try {
    trackRequest(
      { ...base, key: { token_id: "key-off", log_content: false }, trace: keyOffTrace } as unknown as Principal,
      { model: "m", stream: true },
      Date.now(),
    );
    trackRequest({ ...base, system: "pii", trace: systemTrace } as unknown as Principal, { model: "m", stream: true }, Date.now());
    trackRequest({ ...base, trace: maskedTrace } as unknown as Principal, { model: "m", stream: true }, Date.now());
    trackRequest({ ...base, trace: blockedTrace } as unknown as Principal, { model: "m", stream: true }, Date.now());

    setRequestLivePolicy(maskedTrace, { allowed: true, piiEntities: ["EMAIL_ADDRESS"] });
    setRequestLivePolicy(blockedTrace, { allowed: false, piiEntities: null });

    const payload = { choices: [{ message: { role: "assistant", content: "Contact ada@example.com for details" } }] };
    noteRequestOutput(keyOffTrace, payload);
    noteRequestOutput(systemTrace, payload);
    noteRequestOutput(maskedTrace, payload);
    noteRequestOutput(blockedTrace, payload);

    const running = runningEntries().filter((entry) => entry.sessionId === "sess-privacy");
    const liveEntries = running.filter((entry) => entry.output === "live");
    assert.equal(liveEntries.length, 1);
    const text = liveEntries[0]?.live?.entries[0]?.text ?? "";
    assert.equal(text.includes("ada@example.com"), false);
    assert.match(text, /\[EMAIL_ADDRESS\]/);
  } finally {
    finishRequest(keyOffTrace);
    finishRequest(systemTrace);
    finishRequest(maskedTrace);
    finishRequest(blockedTrace);
  }
});

test("requests of a connected hub never show up as running requests or stream their output", async () => {
  const { finishRequest, noteRequestOutput, runningEntries, trackRequest, watchRequestActivity } =
    await import("@/lib/gateway/request-logs/request-activity");
  const trace = { endpoint: "/api/connect/v1/messages" } as RequestTrace;
  const principal = {
    orgId: "",
    userId: "",
    key: { token_id: "key-connect-share", log_content: true },
    client: { session: "sess-connect", agent: "" },
    connect: { shareId: "share-1", accountId: "acct-1", usageCeiling: 100 },
    trace,
  } as unknown as Principal;
  const seen: string[] = [];
  const unwatch = watchRequestActivity((activity) => {
    if (activity.keyId === "key-connect-share") seen.push(activity.kind);
  });
  try {
    trackRequest(principal, { model: "claude-sonnet-5-5", stream: true }, Date.now());
    noteRequestOutput(trace, { choices: [{ message: { role: "assistant", content: "CONNECT_REPLY" } }] });
    assert.equal(
      runningEntries().some((entry) => entry.keyId === "key-connect-share"),
      false,
    );
    assert.deepEqual(seen, []);
  } finally {
    finishRequest(trace);
    unwatch();
  }
});

test("live rows and the pulse leave out requests served to connected hubs", async () => {
  const { outsideConnect } = await import("@/lib/gateway/request-logs/request-log-where");
  const where = await recordedFilter("RequestLog", outsideConnect);
  assert.equal(rowMatches({ endpoint: "/api/connect/v1/messages" }, where), false);
  assert.equal(rowMatches({ endpoint: "/api/v1/messages" }, where), true);
  assert.equal(rowMatches({ endpoint: "/api/connectors" }, where), true);
});

test("logStream sends live output only to a viewer who can read that org", async () => {
  const { liveAccess } = await import("@/lib/updates/live-stream");
  const { logStream } = await import("@/lib/gateway/request-logs/log-stream");
  const { finishRequest, noteRequestOutput, trackRequest } = await import("@/lib/gateway/request-logs/request-activity");
  const visibleTrace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const secretTrace = { endpoint: "/v1/chat/completions" } as RequestTrace;
  const sessionId = "sess-live-output";
  const scope: SpendScope = { orgId: "org-live" };
  const visible = {
    orgId: "org-live",
    userId: "user-live",
    key: { token_id: "key-live" },
    client: { session: sessionId, agent: "claude_code" },
    trace: visibleTrace,
  } as unknown as Principal;
  const secret = {
    ...visible,
    orgId: "org-other",
    trace: secretTrace,
  } as unknown as Principal;
  const phrase = "VISIBLE_REPLY_ALPHA";
  const hidden = "OTHER_ORG_SECRET";
  trackRequest(visible, { model: "claude-sonnet-5-5", stream: true }, Date.now());
  trackRequest(secret, { model: "claude-sonnet-5-5", stream: true }, Date.now());
  noteRequestOutput(visibleTrace, {
    choices: [
      {
        message: {
          role: "assistant",
          content: phrase,
          tool_calls: [{ id: "call_live", type: "function", function: { name: "lookup", arguments: '{"q":1}' } }],
        },
      },
    ],
  });
  noteRequestOutput(secretTrace, { choices: [{ message: { role: "assistant", content: hidden } }] });
  const filters = parseLogFilters({ session: sessionId });
  const sources = {
    loadRows: async () => ({ rows: [], newestMs: null, full: false }),
    loadKey: async () => null,
  };
  const allowedAbort = new AbortController();
  const withheldAbort = new AbortController();
  const allowed = logStream({
    sessionId: "session-live-allowed",
    scope,
    filters,
    sinceMs: NOW,
    signal: allowedAbort.signal,
    pollMs: 60_000,
    heartbeatMs: 60_000,
    notifyMs: 0,
    checkAccess: async () => liveAccess(["spend:read", "logs:content"], scope),
    sources,
  }).getReader();
  const withheld = logStream({
    sessionId: "session-live-withheld",
    scope,
    filters,
    sinceMs: NOW,
    signal: withheldAbort.signal,
    pollMs: 60_000,
    heartbeatMs: 60_000,
    notifyMs: 0,
    checkAccess: async () => liveAccess(["spend:read"], scope),
    sources,
  }).getReader();
  try {
    const allowedText = await readUntil(allowed, (text) => text.includes("event: output"));
    const [running] = eventsOf(allowedText, "running") as { items: { id: string; output: string; orgId?: string }[] }[];
    assert.equal(running?.items.length, 1);
    assert.equal(running?.items[0]?.output, "live");
    assert.equal(running?.items[0]?.orgId, undefined);
    const [output] = eventsOf(allowedText, "output") as {
      id: string;
      clipped: boolean;
      entries: { text: string; callId?: string; name?: string }[];
    }[];
    assert.equal(output?.entries[0]?.text, phrase);
    assert.equal(output?.entries[1]?.name, "lookup");
    assert.equal(output?.entries[1]?.callId, "call_live");
    assert.equal(output?.clipped, false);
    assert.equal(allowedText.includes(hidden), false);

    const withheldStarted = await readUntil(withheld, (text) => text.includes("event: running"));
    const withheldExtra = withheld.read().then((chunk) => (chunk.done || !chunk.value ? "" : new TextDecoder().decode(chunk.value)));
    withheldExtra.catch(() => undefined);
    const withheldRaced = await Promise.race([
      withheldExtra.then((value) => ({ value })),
      new Promise<{ value: null }>((resolve) => setTimeout(() => resolve({ value: null }), 40)),
    ]);
    const withheldText = withheldStarted + (withheldRaced.value ?? "");
    const [blocked] = eventsOf(withheldText, "running") as { items: { output: string }[] }[];
    assert.equal(blocked?.items[0]?.output, "withheld");
    assert.equal(withheldText.includes("event: output"), false);
    assert.equal(withheldText.includes(phrase), false);
    assert.equal(withheldText.includes(hidden), false);
  } finally {
    allowedAbort.abort();
    withheldAbort.abort();
    await allowed.cancel().catch(() => undefined);
    await withheld.cancel().catch(() => undefined);
    finishRequest(visibleTrace);
    finishRequest(secretTrace);
  }
});

test("the web log stream closes before reading any rows if the viewer changes within a company", async () => {
  const { liveAccess } = await import("@/lib/updates/live-stream");
  const { logStream } = await import("@/lib/gateway/request-logs/log-stream");
  const scope = { orgId: "org-a" };
  let reads = 0;
  const abort = new AbortController();
  const reader = logStream({
    sessionId: "web-session",
    webAccessKey: "initial",
    scope,
    filters: parseLogFilters({}),
    sinceMs: NOW,
    signal: abort.signal,
    checkAccess: async () => liveAccess(["spend:read"], scope, "changed"),
    sources: {
      loadRows: async () => {
        reads++;
        return { rows: [], newestMs: null, full: false };
      },
    },
  }).getReader();
  try {
    const text = await readUntil(reader, (value) => value.includes("event:"));
    assert.match(text, /event: expired/);
    assert.equal(reads, 0);
    assert.equal((await reader.read()).done, true);
  } finally {
    abort.abort();
  }
});

test("logStream refuses the first batch when the viewer has changed scope", async () => {
  const { liveAccess } = await import("@/lib/updates/live-stream");
  const { logStream } = await import("@/lib/gateway/request-logs/log-stream");
  const abort = new AbortController();
  const reader = logStream({
    sessionId: "session-logs-2",
    scope: { orgId: "org-a" },
    filters: parseLogFilters({}),
    sinceMs: NOW,
    signal: abort.signal,
    pollMs: 60_000,
    heartbeatMs: 10,
    accessCheckMs: 0,
    checkAccess: async () => liveAccess(["spend:read"], { orgId: "org-b" }),
    sources: {
      loadRows: async () => ({ rows: [], newestMs: null, full: false }),
      loadKey: async () => null,
      running: () => [],
      watch: () => () => undefined,
    },
  }).getReader();
  try {
    const text = await readUntil(reader, (value) => value.includes("event: expired"));
    assert.doesNotMatch(text, /event: (rows|running|output|key)/);
    assert.match(text, /event: expired/);
    assert.equal((await reader.read()).done, true);
  } finally {
    abort.abort();
  }
});

test("logStream withholds an in-flight batch while rechecking an existing grant", async () => {
  const { liveAccess } = await import("@/lib/updates/live-stream");
  const { logStream } = await import("@/lib/gateway/request-logs/log-stream");
  const abort = new AbortController();
  const scope = { orgId: "org-a" };
  const batch = Promise.withResolvers<void>();
  let checks = 0;
  let loads = 0;
  const reader = logStream({
    sessionId: "session-logs-revoked",
    scope,
    filters: parseLogFilters({}),
    sinceMs: NOW,
    signal: abort.signal,
    pollMs: 60_000,
    heartbeatMs: 20,
    accessCheckMs: 0,
    checkAccess: async () => {
      if (++checks === 1) return liveAccess(["spend:read"], scope);
      batch.resolve();
      await new Promise<void>((resolve) => queueMicrotask(resolve));
      return liveAccess([], scope);
    },
    sources: {
      async loadRows() {
        loads++;
        await batch.promise;
        return { rows: [row("held", new Date(NOW).toISOString())], newestMs: NOW, full: false };
      },
    },
  }).getReader();
  try {
    const text = await readUntil(reader, () => false);
    assert.equal(loads, 1);
    assert.equal(checks, 2);
    assert.doesNotMatch(text, /event: (rows|running|output|key)/);
    assert.match(text, /event: expired/);
  } finally {
    abort.abort();
  }
});

test("logStream releases a failed initial check without fetching rows", async () => {
  const { logStream } = await import("@/lib/gateway/request-logs/log-stream");
  let loads = 0;
  const reader = logStream({
    sessionId: "session-logs-unavailable",
    scope: {},
    filters: parseLogFilters({}),
    sinceMs: NOW,
    signal: new AbortController().signal,
    checkAccess: async () => {
      throw new Error("unavailable");
    },
    sources: {
      async loadRows() {
        loads++;
        return { rows: [], newestMs: null, full: false };
      },
    },
  }).getReader();
  const text = await readUntil(reader, () => false);
  assert.equal(loads, 0);
  assert.doesNotMatch(text, /event: (rows|running|output|key)/);
});
