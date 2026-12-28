import assert from "node:assert/strict";
import { test } from "bun:test";
import { indexThreads, transcriptItems } from "@/app/(app)/logs/_components/session-transcript";
import { requestTranscript } from "@/lib/gateway/request-logs/log-content";
import { SessionChatBuilder, type ChatSource } from "@/lib/gateway/request-logs/session-chat";
import type { TranscriptEntry } from "@/types/logs";

const system: TranscriptEntry = { role: "system", kind: "text", text: "You are an agent" };
const ask: TranscriptEntry = { role: "user", kind: "text", text: "List the files" };
const call: TranscriptEntry = { role: "assistant", kind: "tool_call", name: "ls", text: "{}" };
const result: TranscriptEntry = { role: "user", kind: "tool_result", text: "a.txt" };
const answer: TranscriptEntry = { role: "assistant", kind: "text", text: "One file: a.txt" };
const follow: TranscriptEntry = { role: "user", kind: "text", text: "Thanks" };

function source(id: string, input: TranscriptEntry[], output: TranscriptEntry[], extra: Partial<ChatSource["request"]> = {}): ChatSource {
  return {
    request: {
      id,
      createdAt: "2026-01-01T00:00:00.000Z",
      model: "claude",
      status: 200,
      outcome: "ok",
      latencyMs: 10,
      promptTokens: 100,
      completionTokens: 5,
      cacheReadTokens: 0,
      cost: 0,
      error: "",
      ...extra,
    },
    input,
    output,
  };
}

test("a growing history is shown once and later turns only add what is new", () => {
  const builder = new SessionChatBuilder();
  builder.add(source("r1", [system, ask], [call]));
  builder.add(source("r2", [system, ask, call, result], [answer], { cacheReadTokens: 90 }));
  builder.add(source("r3", [system, ask, call, result, answer, follow], [answer]));
  const [thread, ...others] = builder.threads();
  assert.equal(others.length, 0);
  assert.deepEqual(thread!.system, [system]);
  assert.deepEqual(
    thread!.turns.map((turn) => turn.input),
    [[ask], [result], [follow]],
  );
  assert.deepEqual(
    thread!.turns.map((turn) => turn.output),
    [[call], [answer], [answer]],
  );
  assert.deepEqual(
    thread!.turns.map((turn) => turn.request.resent),
    [0, 2, 4],
  );
  assert.equal(thread!.turns[1]!.request.cacheReadTokens, 90);
});

test("requests with another system prompt become a side conversation and the main thread continues", () => {
  const builder = new SessionChatBuilder();
  const titler: TranscriptEntry = { role: "system", kind: "text", text: "Write a title" };
  builder.add(source("r1", [system, ask], [call]));
  builder.add(source("r2", [titler, ask], [{ role: "assistant", kind: "text", text: "Files" }]));
  builder.add(source("r3", [system, ask, call, result], [answer]));
  const threads = builder.threads();
  assert.equal(threads.length, 2);
  assert.deepEqual(
    threads[0]!.turns.map((turn) => turn.request.id),
    ["r1", "r3"],
  );
  assert.deepEqual(
    threads[1]!.turns.map((turn) => turn.request.id),
    ["r2"],
  );
  assert.equal(threads[0]!.kind, "main");
  assert.equal(threads[1]!.kind, "helper");
  assert.equal(threads[1]!.parent, null);
  assert.equal(threads[1]!.title, "List the files");
  assert.deepEqual(
    threads[0]!.turns.map((turn) => turn.restart),
    [false, false],
  );
  assert.equal(threads[1]!.turns[0]!.restart, false);
});

test("a request sent again with the same reply is marked instead of duplicated", () => {
  const builder = new SessionChatBuilder();
  builder.add(source("r1", [system, ask], [answer]));
  builder.add(source("r2", [system, ask], [answer], { outcome: "cache_hit" }));
  const [thread] = builder.threads();
  assert.equal(thread!.turns[1]!.request.repeated, true);
  assert.deepEqual(thread!.turns[1]!.output, []);
  assert.deepEqual(thread!.turns[1]!.input, []);
});

test("a history that shrinks starts a new thread", () => {
  const builder = new SessionChatBuilder();
  builder.add(source("r1", [system, ask, call, result, answer, follow], [answer]));
  builder.add(source("r2", [system, ask], [answer]));
  const threads = builder.threads();
  assert.equal(threads.length, 2);
  assert.equal(threads[0]!.kind, "main");
  assert.equal(threads[0]!.turns[0]!.restart, false);
  assert.equal(threads[1]!.turns[0]!.restart, true);
  assert.equal(threads[1]!.parent, null);
  assert.equal(threads[1]!.kind, "helper");
});

test("long entries are clipped", () => {
  const builder = new SessionChatBuilder();
  builder.add(source("r1", [system, { ...ask, text: "x".repeat(30_000) }], []));
  const text = builder.threads()[0]!.turns[0]!.input[0]!.text;
  assert.ok(text.length < 30_000);
  assert.match(text, /… \[\+10000 chars\]$/);
});

test("media parts keep a name and a remote link but never inline data", () => {
  const entries = requestTranscript({
    messages: [
      {
        role: "user",
        content: [
          { type: "image_url", image_url: { url: "https://example.com/cat.png" } },
          { type: "image", source: { type: "base64", media_type: "image/png", data: "[binary · 20 chars]" } },
          { type: "file", file: { filename: "report.pdf", file_data: "[binary · 90 chars]" } },
          { type: "image_url", image_url: { url: "[binary · 2022 chars]" } },
        ],
      },
    ],
  });
  assert.deepEqual(entries, [
    { role: "user", kind: "media", text: "image", url: "https://example.com/cat.png" },
    { role: "user", kind: "media", text: "image", name: "image/png" },
    { role: "user", kind: "media", text: "file", name: "report.pdf" },
    { role: "user", kind: "media", text: "image" },
  ]);
});

const reviewer: TranscriptEntry = { role: "system", kind: "text", text: "You review patches" };

test("the earliest user conversation stays main when a later helper has more turns", () => {
  const builder = new SessionChatBuilder();
  const titler: TranscriptEntry = { role: "system", kind: "text", text: "Write a title" };
  const hello: TranscriptEntry = { role: "user", kind: "text", text: "Hello there" };
  const titled: TranscriptEntry = { role: "assistant", kind: "text", text: "Hello" };
  builder.add(source("r1", [system, ask], [answer]));
  builder.add(source("h1", [titler, hello], [titled]));
  builder.add(source("h2", [titler, hello, titled, { role: "user", kind: "text", text: "More context" }], [titled]));
  builder.add(source("h3", [titler, hello, titled, { role: "user", kind: "text", text: "More context" }, titled, follow], [titled]));
  const threads = builder.threads();
  assert.equal(threads[0]!.kind, "main");
  assert.equal(threads[0]!.id, "r1");
  assert.equal(threads[0]!.turns.length, 1);
  assert.equal(threads[1]!.kind, "helper");
  assert.ok(threads[1]!.turns.length > threads[0]!.turns.length);
  assert.equal(threads[1]!.title, "Hello there");
  assert.equal(threads[1]!.parent, null);
  assert.deepEqual(threads[1]!.stats, {
    requests: 3,
    errors: 0,
    cost: 0,
    promptTokens: 300,
    completionTokens: 15,
    startedAt: "2026-01-01T00:00:00.000Z",
    endedAt: "2026-01-01T00:00:00.000Z",
  });
});

test("a leading title request does not become the main conversation", () => {
  const builder = new SessionChatBuilder();
  const titler: TranscriptEntry = { role: "system", kind: "text", text: "Write a title" };
  builder.add(source("t1", [titler, { role: "user", kind: "text", text: "Name this" }], [answer]));
  builder.add(source("r1", [system, ask], [answer]));
  builder.add(source("s1", [{ role: "system", kind: "text", text: "Summarize the conversation" }, ask], [answer]));
  builder.add(source("c1", [{ role: "system", kind: "text", text: "Compact the context into a factual summary" }, ask], [answer]));
  const threads = builder.threads();
  assert.deepEqual(
    threads.map((thread) => thread.kind),
    ["helper", "main", "helper", "helper"],
  );
  assert.equal(threads.find((thread) => thread.kind === "main")!.id, "r1");
});

test("a tool call that names another request parents that thread", () => {
  const builder = new SessionChatBuilder();
  const spawn: TranscriptEntry = { role: "assistant", kind: "tool_call", name: "read", callId: "call_9", text: '{"requestId":"r2"}' };
  builder.add(source("r1", [system, ask], [spawn]));
  builder.add(source("r2", [reviewer, { role: "user", kind: "text", text: "Review the diff" }], [answer]));
  const threads = builder.threads();
  assert.equal(threads[0]!.kind, "main");
  assert.equal(threads[1]!.kind, "subagent");
  assert.deepEqual(threads[1]!.parent, { threadId: "r1", requestId: "r1", callId: "call_9" });
  assert.deepEqual(threads[0]!.turns[0]!.children, ["r2"]);
  assert.equal(threads[1]!.title, "Review the diff");
});

test("a later user message that names another request parents that thread", () => {
  const builder = new SessionChatBuilder();
  const spawn: TranscriptEntry = { role: "assistant", kind: "tool_call", name: "bash", callId: "call_b", text: "{}" };
  builder.add(source("r1", [system, ask], [spawn]));
  builder.add(source("r2", [reviewer, { role: "user", kind: "text", text: "Review the diff" }], [answer]));
  builder.add(source("r3", [system, ask, spawn, result, { role: "user", kind: "text", text: "child request r2 finished" }], [answer]));
  const threads = builder.threads();
  assert.equal(threads.length, 2);
  assert.equal(threads[1]!.kind, "subagent");
  assert.deepEqual(threads[1]!.parent, { threadId: "r1", requestId: "r1", callId: "call_b" });
  assert.deepEqual(threads[0]!.turns[0]!.children, ["r2"]);
  assert.deepEqual(threads[0]!.turns[1]!.children, []);
});

test("the session transcript places each subagent once and keeps independent helpers separate", () => {
  const builder = new SessionChatBuilder();
  const spawn = { ...call, callId: "call_9", text: '{"requestId":"r2"}' };
  builder.add(source("r1", [system, ask], [spawn, answer]));
  builder.add(source("r2", [reviewer, ask], [answer]));
  builder.add(source("r3", [{ ...system, text: "Write a title" }, ask], [answer]));
  const threads = builder.threads();
  threads[0]!.turns[0]!.children.push("r2", "r3", "missing");
  threads[1]!.turns[0]!.children.push("r1");
  const { main, children, others } = indexThreads(threads, "r1");
  assert.equal(main, threads[0]);
  assert.deepEqual(others, [threads[2]]);
  assert.deepEqual(
    transcriptItems(main!, children).map((item) => item.key),
    ["r1:0", "r1:1", "r1:thread:r2", "r1:2", "r1:footer"],
  );
  assert.equal(
    transcriptItems(threads[1]!, children).some((item) => item.type === "thread"),
    false,
  );
});

test("a missing call keeps a referenced subagent after the footer and a closed client omits the error row", () => {
  const builder = new SessionChatBuilder();
  builder.add(source("r1", [system, ask], [{ ...call, callId: "call_9", text: '{"requestId":"r2"}' }], { status: 499 }));
  builder.add(source("r2", [reviewer, ask], [answer], { status: 500 }));
  const threads = builder.threads();
  const turn = threads[0]!.turns[0]!;
  turn.output = [];
  turn.children = [];
  const { main, children, others } = indexThreads(threads, null);
  assert.deepEqual(others, []);
  assert.deepEqual(
    transcriptItems(main!, children).map((item) => item.type),
    ["entry", "footer", "thread"],
  );
  assert.deepEqual(
    transcriptItems(threads[1]!, children).map((item) => item.type),
    ["entry", "entry", "error", "footer"],
  );
});

test("a subagent tool call id in the next thread's first user text links that thread", () => {
  const builder = new SessionChatBuilder();
  const spawn: TranscriptEntry = { role: "assistant", kind: "tool_call", name: "spawn_agent", callId: "call_agent_7", text: '{"task":"lint"}' };
  builder.add(source("r1", [system, ask], [spawn]));
  builder.add(source("r2", [reviewer, { role: "user", kind: "text", text: "Handle call_agent_7 and lint the repo" }], [answer]));
  const threads = builder.threads();
  assert.equal(threads[1]!.kind, "subagent");
  assert.deepEqual(threads[1]!.parent, { threadId: "r1", requestId: "r1", callId: "call_agent_7" });
  assert.equal(threads[1]!.title, "Handle call_agent_7 and lint the repo");
});

test("a call id does not invent a parent for an ordinary tool", () => {
  const builder = new SessionChatBuilder();
  const read: TranscriptEntry = { role: "assistant", kind: "tool_call", name: "read_file", callId: "call_read_1", text: "{}" };
  builder.add(source("r1", [system, ask], [read]));
  builder.add(source("r2", [reviewer, { role: "user", kind: "text", text: "Follow call_read_1" }], [answer]));
  const threads = builder.threads();
  assert.equal(threads[1]!.parent, null);
  assert.equal(threads[1]!.kind, "helper");
  assert.equal(threads[1]!.title, "Follow call_read_1");
  assert.deepEqual(threads[0]!.turns[0]!.children, []);
});

test("a title task started by a tool call is a subagent", () => {
  const builder = new SessionChatBuilder();
  const task: TranscriptEntry = { role: "assistant", kind: "tool_call", name: "task", callId: "call_task_1", text: '{"requestId":"t1"}' };
  const titler: TranscriptEntry = { role: "system", kind: "text", text: "Write a title" };
  builder.add(source("r1", [system, ask], [task]));
  builder.add(source("t1", [titler, { role: "user", kind: "text", text: "Name this" }], [answer]));
  const threads = builder.threads();
  assert.equal(threads[0]!.kind, "main");
  assert.equal(threads[1]!.kind, "subagent");
  assert.deepEqual(threads[1]!.parent, { threadId: "r1", requestId: "r1", callId: "call_task_1" });
});

test("a subagent without user text is titled from the tool name", () => {
  const builder = new SessionChatBuilder();
  const task: TranscriptEntry = { role: "assistant", kind: "tool_call", name: "delegate", callId: "call_d", text: '{"requestId":"r2"}' };
  builder.add(source("r1", [system, ask], [task]));
  builder.add(source("r2", [reviewer, call], [answer]));
  const threads = builder.threads();
  assert.equal(threads[1]!.kind, "subagent");
  assert.equal(threads[1]!.title, "delegate");
});

test("thread stats count errors other than a closed client and span the turns", () => {
  const builder = new SessionChatBuilder();
  builder.add(
    source("r1", [system, ask], [answer], {
      status: 500,
      cost: 2,
      promptTokens: 10,
      completionTokens: 4,
      createdAt: "2026-01-01T00:00:00.000Z",
    }),
  );
  builder.add(
    source("r2", [system, ask, answer, follow], [answer], {
      status: 499,
      cost: 3,
      promptTokens: 1,
      completionTokens: 1,
      createdAt: "2026-01-01T00:01:00.000Z",
    }),
  );
  builder.add(
    source("r3", [system, ask, answer, follow, answer, follow], [answer], {
      status: 400,
      cost: 4,
      promptTokens: 5,
      completionTokens: 2,
      createdAt: "2026-01-01T00:02:00.000Z",
    }),
  );
  const [thread] = builder.threads();
  assert.deepEqual(thread!.stats, {
    requests: 3,
    errors: 2,
    cost: 9,
    promptTokens: 16,
    completionTokens: 7,
    startedAt: "2026-01-01T00:00:00.000Z",
    endedAt: "2026-01-01T00:02:00.000Z",
  });
});

test("titles are clipped from the first user text", () => {
  const builder = new SessionChatBuilder();
  builder.add(source("r1", [system, { ...ask, text: `word ${"x".repeat(200)}` }], []));
  const title = builder.threads()[0]!.title;
  assert.ok(title.length <= 80);
  assert.match(title, /…$/);
  assert.equal(title.includes("Side conversation"), false);
});

test("the same call id is one entry even when the argument text differs", () => {
  const builder = new SessionChatBuilder();
  const first: TranscriptEntry = { ...call, callId: "call_1", text: '{"path":"a"}' };
  const echoed: TranscriptEntry = { ...call, callId: "call_1", text: '{"path":"a"}\n' };
  builder.add(source("r1", [system, ask], [first]));
  builder.add(source("r2", [system, ask, echoed, result], [answer]));
  const [thread, ...others] = builder.threads();
  assert.equal(others.length, 0);
  assert.deepEqual(
    thread!.turns.map((turn) => turn.input),
    [[ask], [result]],
  );
});

test("a call id on only one side still matches the echoed text", () => {
  const builder = new SessionChatBuilder();
  const first: TranscriptEntry = { ...call, callId: "call_1" };
  builder.add(source("r1", [system, ask], [first]));
  builder.add(source("r2", [system, ask, call, result], [answer]));
  const [thread] = builder.threads();
  assert.equal(builder.threads().length, 1);
  assert.deepEqual(thread!.turns[1]!.input, [result]);
});

test("a different call id is not the echoed call and does not start a thread", () => {
  const builder = new SessionChatBuilder();
  const first: TranscriptEntry = { ...call, callId: "call_1" };
  const other: TranscriptEntry = { ...call, callId: "call_2" };
  builder.add(source("r1", [system, ask], [first]));
  builder.add(source("r2", [system, ask, other, result], [answer]));
  const [thread, ...others] = builder.threads();
  assert.equal(others.length, 0);
  assert.deepEqual(thread!.turns[1]!.input, [other, result]);
});

test("subagent tool calls link spawned threads by matching task prompt", () => {
  const builder = new SessionChatBuilder();
  const spawnA: TranscriptEntry = {
    role: "assistant",
    kind: "tool_call",
    name: "Agent",
    callId: "toolu_a",
    text: JSON.stringify({ prompt: "Inspect the log table scrolling performance across tabs" }),
  };
  const spawnB: TranscriptEntry = {
    role: "assistant",
    kind: "tool_call",
    name: "Task",
    callId: "toolu_b",
    text: JSON.stringify({ task: "Verify live SSE streaming redaction for PII policies" }),
  };
  builder.add(source("r1", [system, ask], [spawnA, spawnB]));
  builder.add(
    source("r2", [reviewer, { role: "user", kind: "text", text: "Inspect the log table scrolling performance across tabs" }], [answer]),
  );
  builder.add(source("r3", [reviewer, { role: "user", kind: "text", text: "Verify live SSE streaming redaction for PII policies" }], [answer]));
  const threads = builder.threads();
  assert.equal(threads[0]!.kind, "main");
  assert.equal(threads[1]!.kind, "subagent");
  assert.deepEqual(threads[1]!.parent, { threadId: "r1", requestId: "r1", callId: "toolu_a" });
  assert.equal(threads[2]!.kind, "subagent");
  assert.deepEqual(threads[2]!.parent, { threadId: "r1", requestId: "r1", callId: "toolu_b" });
  assert.deepEqual(threads[0]!.turns[0]!.children, ["r2", "r3"]);
});
