import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test, afterEach, beforeEach } from "bun:test";
import { fileURLToPath } from "node:url";
import type { AuthenticatedSession } from "@/types/auth";
import type { GlobalWithWorkerBoot } from "@/types/jobs";
import type { DiscoveredModel } from "@/types/providers";
import { recordedDb } from "./support/recorded-db";
import { matchesWhere, type TableRow } from "./support/db-match";
import { memoryHandlers } from "./support/memory-db";

const root = fileURLToPath(new URL("../..", import.meta.url));

type FakeProvider = {
  id: string;
  name: string;
  kind: string;
  baseUrl: string;
  apiKey: string;
  discovered: unknown;
  zdr: boolean;
  retentionDays: number | null;
  region: string;
  noTraining: boolean;
  enabled: boolean;
  restricted: boolean;
  internal: boolean;
  newModels: string;
  createdAt: Date;
  updatedAt: Date;
};

type FakeDeployment = {
  id: string;
  groupAlias: string;
  model: string;
  providerId: string;
  kind?: string;
  costInput?: string;
  costOutput?: string;
};

type FakeGroup = {
  alias: string;
  vendor: string;
  displayName: string;
  autoRoutes: boolean | null;
  enabled: boolean;
  strategy?: string;
};

type FakeEntry = {
  providerId: string;
  upstreamId: string;
  name: string;
  vendor: string;
  alias: string;
  source: string;
  confidence: number;
  disabled: boolean;
  classifiedAt: Date | null;
  updatedAt: Date;
};

const db = {
  providers: new Map<string, FakeProvider>(),
  deployments: [] as FakeDeployment[],
  groups: [] as FakeGroup[],
  entries: new Map<string, FakeEntry>(),
  settings: new Map<string, string>(),
  audit: [] as { actor: string; action: string; objectId: string; afterJson: string }[],
  webhook: "",
  enterprise: {} as Record<string, unknown>,
};

const entryKey = (row: { providerId: string; upstreamId: string }) => `${row.providerId}|${row.upstreamId}`;

const entryRows = () => [...db.entries.values()] as unknown as TableRow[];

function enterpriseRow(): TableRow {
  return { key: "enterprise", value: JSON.stringify({ ...db.enterprise, ...(db.webhook ? { alert_webhook: db.webhook } : {}) }) };
}

recordedDb.base = {
  ProviderConnection: memoryHandlers({
    rows: () => [...db.providers.values()] as unknown as TableRow[],
    replace: (rows) => {
      db.providers = new Map(rows.map((row) => [row.id as string, row as unknown as FakeProvider]));
    },
    keys: [["id"]],
    touch: 1_000,
  }),
  Deployment: memoryHandlers({
    rows: () => db.deployments as unknown as TableRow[],
    replace: (rows) => {
      db.deployments = rows as unknown as FakeDeployment[];
    },
    keys: [["id"]],
    defaults: () => ({ id: `d${db.deployments.length + 1}` }),
    relations: { provider: (row) => (db.providers.get(row.providerId as string) as unknown as TableRow) ?? null },
  }),
  ModelGroup: memoryHandlers({
    rows: () => db.groups as unknown as TableRow[],
    replace: (rows) => {
      db.groups = rows as unknown as FakeGroup[];
    },
    keys: [["alias"]],
    defaults: () => ({ enabled: true, autoRoutes: null, extraNames: [] }),
    relations: {
      deployments: (row) => db.deployments.filter((deployment) => deployment.groupAlias === row.alias) as unknown as TableRow[],
      priceWindows: () => [],
    },
    nested: {
      deployments: (group, steps) => {
        for (const step of steps.filter((entry) => entry.method === "create")) {
          for (const deployment of step.args[0] as Omit<FakeDeployment, "id" | "groupAlias">[]) {
            db.deployments.push({ id: `d${db.deployments.length + 1}`, groupAlias: group.alias as string, ...deployment });
          }
        }
      },
    },
  }),
  CatalogEntry: memoryHandlers({
    rows: entryRows,
    replace: (rows) => {
      db.entries = new Map(rows.map((row) => [entryKey(row as unknown as FakeEntry), row as unknown as FakeEntry]));
    },
    keys: [["providerId", "upstreamId"]],
    defaults: () => ({ classifiedAt: null, updatedAt: new Date() }),
  }),
  GatewayAuditLog: {
    create: (call) => {
      db.audit.push(call.data as (typeof db.audit)[number]);
      return call.data;
    },
  },
  Setting: {
    ...memoryHandlers({
      rows: () => [...db.settings.entries()].map(([key, value]) => ({ key, value })),
      replace: (rows) => {
        db.settings = new Map(rows.map((row) => [row.key as string, row.value as string]));
      },
      keys: [["key"]],
    }),
    first: (call) => {
      const rows = [enterpriseRow(), ...[...db.settings.entries()].map(([key, value]) => ({ key, value }))];
      return rows.find((row) => matchesWhere(row, call.where)) ?? null;
    },
  },
};

delete process.env.REDIS_URL;

const realFetch = globalThis.fetch;
let calls: { url: string; init?: RequestInit }[] = [];

function respondWith(handler: (url: string) => Response | Promise<Response>) {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url);
  }) as typeof fetch;
}

function modelsResponse(ids: string[], price: Record<string, string> = {}) {
  return Response.json({
    data: ids.map((id) => ({
      id,
      name: id,
      ...(price[id] ? { pricing: { prompt: price[id], completion: price[id] } } : {}),
    })),
  });
}

function model(id: string, extra: Partial<DiscoveredModel> = {}): DiscoveredModel {
  return {
    id,
    name: id,
    ownedBy: "openai",
    contextLength: 0,
    costInputPer1k: 0,
    costOutputPer1k: 0,
    priceSource: "none",
    ...extra,
  };
}

function seedProvider(discovered: DiscoveredModel[], extra: Partial<FakeProvider> = {}) {
  const row: FakeProvider = {
    id: `p${db.providers.size + 1}`,
    name: "Router",
    kind: "openrouter",
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: "sk-test",
    discovered,
    zdr: false,
    retentionDays: null,
    region: "",
    noTraining: false,
    enabled: true,
    restricted: false,
    internal: false,
    newModels: "auto",
    createdAt: new Date("2026-10-01T00:00:00.000Z"),
    updatedAt: new Date("2026-10-01T00:00:00.000Z"),
    ...extra,
  };
  db.providers.set(row.id, row);
  return row;
}

function load() {
  return import("@/lib/gateway/upstreams/discovery");
}

beforeEach(() => {
  db.providers.clear();
  db.deployments = [];
  db.groups = [];
  db.entries.clear();
  db.settings.clear();
  db.audit = [];
  db.webhook = "";
  db.enterprise = {};
  calls = [];
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

test("diffDiscovered reports added, removed, and repriced ids regardless of order", async () => {
  const { diffDiscovered } = await load();
  const diff = diffDiscovered(
    [model("b"), model("a", { costInputPer1k: 1, costOutputPer1k: 2 }), model("gone")],
    [model("new"), model("a", { costInputPer1k: 1, costOutputPer1k: 3 }), model("b")],
  );
  assert.deepEqual(diff.added, ["new"]);
  assert.deepEqual(diff.removed, ["gone"]);
  assert.deepEqual(diff.repriced, [{ id: "a", from: { in: 1, out: 2 }, to: { in: 1, out: 3 } }]);
  assert.equal(diff.changed, true);
});

test("diffDiscovered ignores reordering but notices metadata edits", async () => {
  const { diffDiscovered } = await load();
  const reordered = diffDiscovered([model("a"), model("b")], [model("b"), model("a")]);
  assert.equal(reordered.changed, false);
  const renamed = diffDiscovered([model("a")], [model("a", { name: "A v2" })]);
  assert.equal(renamed.changed, true);
  assert.deepEqual(renamed.added, []);
  assert.deepEqual(renamed.removed, []);
  assert.deepEqual(renamed.repriced, []);
});

test("TypeSafe discovery recognizes the native named models and aliases", async () => {
  const { fetchProviderModels } = await load();
  respondWith(() => Response.json({ models: [{ name: "jev-latest" }, { name: "jev-1.14", release_date: "2026-10-01" }] }));
  const models = await fetchProviderModels("typesafe", "", "provider-key");
  assert.equal(calls[0].url, "https://api.typesafe.ai/v1/models");
  assert.equal(new Headers(calls[0].init?.headers).get("authorization"), "Bearer provider-key");
  assert.deepEqual(
    models.map((entry) => entry.id),
    ["jev-latest", "jev-1.14"],
  );
  assert.deepEqual(models[1].systemOne, { releaseDate: "2026-10-01", text: false });
});

test("fetchProviderModels maps OpenRouter pricing and sends attribution headers", async () => {
  const { fetchProviderModels } = await load();
  respondWith(() => modelsResponse(["openai/gpt-x"], { "openai/gpt-x": "0.000002" }));
  const models = await fetchProviderModels("openrouter", "https://openrouter.ai/api/v1", "sk-or");
  assert.equal(
    calls[0].url,
    "https://openrouter.ai/api/v1/models?output_modalities=text,decisions,image,audio,speech,transcription,video,rerank",
  );
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer sk-or");
  assert.equal(headers["X-Title"], "LLM Hub");
  assert.equal(models.length, 1);
  assert.equal(models[0].priceSource, "provider");
  assert.equal(models[0].costInputPer1k, 0.002);
});

test("fetchProviderModels uses Anthropic headers and maps upstream errors to codes", async () => {
  const { fetchProviderModels } = await load();
  respondWith(() => modelsResponse(["claude-x"]));
  await fetchProviderModels("anthropic", "", "sk-ant");
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/models");
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers["x-api-key"], "sk-ant");
  assert.equal(headers.Authorization, undefined);

  respondWith(() => new Response("{}", { status: 401 }));
  await assert.rejects(fetchProviderModels("openai", "", "bad"), { message: "UPSTREAM_AUTH" });
  respondWith(() => new Response("{}", { status: 502 }));
  await assert.rejects(fetchProviderModels("openai", "", "k"), { message: "UPSTREAM_FAILED" });
  respondWith(() => Promise.reject(new TypeError("fetch failed")));
  await assert.rejects(fetchProviderModels("openai", "", "k"), { message: "UPSTREAM_FAILED" });
  await assert.rejects(fetchProviderModels("openai_compat", "", "k"), {
    message: "BASE_URL_REQUIRED",
  });
});

test("fetchProviderModels reads the context window of every list shape but never the output cap", async () => {
  const { fetchProviderModels, withMuseWindows } = await load();
  respondWith(() =>
    Response.json({
      data: [
        { id: "claude-opus-5-5", display_name: "Claude Opus 5.5", max_input_tokens: 1_000_000, max_tokens: 128_000 },
        { id: "claude-haiku-4-5", max_tokens: 64_000 },
      ],
    }),
  );
  const windows = (models: DiscoveredModel[]) => models.map((row) => [row.id, row.contextLength]);
  const expected = [
    ["claude-opus-5-5", 1_000_000],
    ["claude-haiku-4-5", 0],
  ];
  assert.deepEqual(windows(await fetchProviderModels("anthropic", "", "sk-ant")), expected);
  assert.deepEqual(windows(await fetchProviderModels("claude", "", "oauth-token")), expected);
  respondWith(() =>
    Response.json({
      data: [
        { id: "openai/gpt-x", context_length: 400_000, top_provider: { context_length: 272_000 } },
        { id: "z-ai/glm", top_provider: { context_length: "131072" } },
        { id: "mistral-large", max_context_length: 131_072 },
        { id: "served", max_model_len: 32_768 },
        { id: "junk", context_length: 0, context_window: -1, max_model_len: "n/a" },
      ],
    }),
  );
  assert.deepEqual(windows(await fetchProviderModels("openai_compat", "http://local.test/v1", "k")), [
    ["openai/gpt-x", 400_000],
    ["z-ai/glm", 131_072],
    ["mistral-large", 131_072],
    ["served", 32_768],
    ["junk", 0],
  ]);
  respondWith(() =>
    Response.json({ models: [{ slug: "gpt-x-codex", visibility: "list", context_window: 272_000, max_context_window: 400_000 }] }),
  );
  assert.deepEqual(windows(await fetchProviderModels("codex", "", "token")), [["gpt-x-codex", 400_000]]);
  assert.deepEqual(windows(withMuseWindows([model("muse-spark-1.3"), model("muse-new"), model("muse-wonder-1.0", { contextLength: 5 })])), [
    ["muse-spark-1.3", 1_048_576],
    ["muse-new", 0],
    ["muse-wonder-1.0", 5],
  ]);
});

test("first refresh records a baseline without listing every model", async () => {
  const { refreshProviderModels } = await load();
  const row = seedProvider([]);
  respondWith(() => modelsResponse(["a", "b", "c"]));
  const { provider, diff } = await refreshProviderModels(row, "user-1");
  assert.equal((provider.discovered as DiscoveredModel[]).length, 3);
  assert.equal(diff.added.length, 3);
  assert.equal(db.audit.length, 1);
  assert.equal(db.audit[0].action, "provider.models_discovered");
  assert.equal(db.audit[0].actor, "user-1");
  assert.deepEqual(JSON.parse(db.audit[0].afterJson), {
    name: "Router",
    kind: "openrouter",
    count: 3,
  });
});

test("refresh records added and removed models and the groups still routing to them", async () => {
  const { refreshProviderModels } = await load();
  const row = seedProvider([model("keep"), model("old")]);
  db.deployments.push(
    { id: "d1", groupAlias: "old-alias", model: "old", providerId: row.id },
    { id: "d2", groupAlias: "keep", model: "keep", providerId: row.id },
    { id: "d3", groupAlias: "other", model: "old", providerId: "elsewhere" },
  );
  db.webhook = "https://hooks.example.test/llmhub";
  let alertBody = "";
  respondWith(async (url) => {
    if (url === db.webhook) {
      alertBody = String(calls.at(-1)?.init?.body ?? "");
      return new Response("ok");
    }
    return modelsResponse(["keep", "fresh"]);
  });

  const { diff } = await refreshProviderModels(row, "worker");
  assert.deepEqual(diff.added, ["fresh"]);
  assert.deepEqual(diff.removed, ["old"]);

  const changed = db.audit.find((a) => a.action === "provider.models_changed");
  assert.ok(changed);
  assert.equal(changed.actor, "worker");
  const after = JSON.parse(changed.afterJson);
  assert.deepEqual(after.added, ["fresh"]);
  assert.deepEqual(after.removed, ["old"]);
  assert.deepEqual(after.affected, [{ deployment: "d1", group: "old-alias", model: "old" }]);

  const alert = JSON.parse(alertBody);
  assert.equal(alert.event, "provider_models_changed");
  assert.match(alert.message, /1 added, 1 removed/);
  assert.match(alert.message, /removed old/);
  assert.match(alert.message, /old-alias/);
  assert.ok(db.audit.some((a) => a.action === "alert_delivered"));
});

test("refresh writes nothing when the provider list is unchanged", async () => {
  const { refreshProviderModels } = await load();
  const row = seedProvider([model("a", { ownedBy: "openrouter" })]);
  respondWith(() => modelsResponse(["a"]));
  const { provider, diff } = await refreshProviderModels(row, "worker");
  assert.equal(diff.changed, false);
  assert.equal(provider, row);
  assert.equal(db.audit.length, 0);
});

test("refresh keeps the previous list when the provider suddenly returns none", async () => {
  const { refreshProviderModels } = await load();
  const row = seedProvider([model("a")]);
  respondWith(() => modelsResponse([]));
  await assert.rejects(refreshProviderModels(row, "worker"), { message: "UPSTREAM_EMPTY" });
  assert.deepEqual(db.providers.get(row.id)?.discovered, [model("a")]);
  assert.equal(db.audit.length, 0);
});

test("refresh yields to a concurrent writer instead of double-recording", async () => {
  const { refreshProviderModels } = await load();
  const row = seedProvider([model("a")]);
  db.providers.set(row.id, { ...row, updatedAt: new Date("2026-10-02T00:00:00.000Z") });
  respondWith(() => modelsResponse(["a", "b"]));
  const { provider, diff } = await refreshProviderModels(row, "worker");
  assert.equal(diff.changed, false);
  assert.equal(provider.updatedAt.toISOString(), "2026-10-02T00:00:00.000Z");
  assert.equal(db.audit.length, 0);
});

test("runModelSync keeps going when one provider fails", async () => {
  const { runModelSync } = await import("@/worker/model-sync");
  seedProvider([model("a")], { name: "Broken", baseUrl: "https://broken.example.test/v1" });
  seedProvider([model("a")], { name: "Healthy", baseUrl: "https://healthy.example.test/v1" });
  respondWith((url) => (url.startsWith("https://broken.") ? new Response("{}", { status: 503 }) : modelsResponse(["a", "b"])));
  const result = await runModelSync();
  assert.deepEqual(result, { providers: 2, changed: 1, failed: 1, skipped: false });
  assert.equal(db.audit.filter((a) => a.action === "provider.models_changed").length, 1);
  const state = JSON.parse(db.settings.get("model_catalog_state") ?? "{}");
  assert.deepEqual(
    state.failed.map((row: { name: string; code: string }) => [row.name, row.code]),
    [["Broken", "UPSTREAM_FAILED"]],
  );
  assert.equal(db.settings.has("model_catalog_lock"), false);
});

test("runModelSync serves the cached catalog until two hours have passed", async () => {
  const { runModelSync } = await import("@/worker/model-sync");
  seedProvider([model("a")]);
  respondWith(() => modelsResponse(["a"]));
  assert.equal((await runModelSync()).skipped, false);
  const fetches = calls.length;
  assert.deepEqual(await runModelSync(), { providers: 0, changed: 0, failed: 0, skipped: true });
  assert.equal(calls.length, fetches);

  const state = JSON.parse(db.settings.get("model_catalog_state")!);
  db.settings.set("model_catalog_state", JSON.stringify({ ...state, refreshedAt: new Date(Date.now() - 7_200_000).toISOString() }));
  assert.equal((await runModelSync()).skipped, false);
  assert.ok(calls.length > fetches);
});

test("a manual refresh bypasses the cache but never runs twice at once", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  seedProvider([model("a")]);
  respondWith(() => modelsResponse(["a"]));
  await refreshCatalog({ actor: "worker", force: false });
  assert.equal((await refreshCatalog({ actor: "user-1", force: true })).skipped, false);

  db.settings.set("model_catalog_lock", String(Date.now() + 60_000));
  await assert.rejects(refreshCatalog({ actor: "user-1", force: true }), { message: "CATALOG_BUSY" });
  db.settings.set("model_catalog_state", JSON.stringify({ refreshedAt: "2026-01-01T00:00:00.000Z" }));
  assert.equal((await refreshCatalog({ actor: "worker", force: false })).skipped, true);

  db.settings.set("model_catalog_lock", String(Date.now() - 1));
  assert.equal((await refreshCatalog({ actor: "worker", force: false })).skipped, false);
});

test("the catalog groups the same model across providers and keeps routes and aliases stable", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const router = seedProvider([], { name: "OpenRouter" });
  respondWith(() => modelsResponse(["anthropic/claude-sonnet-4.5"]));
  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(db.entries.get(`${router.id}|anthropic/claude-sonnet-4.5`)?.alias, "claude-sonnet-4.5");

  const direct = seedProvider([], {
    name: "Anthropic",
    kind: "anthropic",
    baseUrl: "https://anthropic.example.test",
  });
  respondWith((url) =>
    url.startsWith("https://anthropic.") ? modelsResponse(["claude-sonnet-4-5-20250929"]) : modelsResponse(["anthropic/claude-sonnet-4.5"]),
  );
  await refreshCatalog({ actor: "worker", force: true });
  const entry = db.entries.get(`${direct.id}|claude-sonnet-4-5-20250929`);
  assert.equal(entry?.alias, "claude-sonnet-4.5");
  assert.equal(entry?.source, "rule");
  assert.equal(entry?.vendor, "anthropic");
  assert.equal(db.deployments.length, 0);
});

test("aliases with automatic routing take in trusted new providers only", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  db.groups.push({ alias: "gpt-4o", vendor: "openai", displayName: "", autoRoutes: true, enabled: true });
  const router = seedProvider([], { name: "OpenRouter" });
  const local = seedProvider([], {
    name: "Local",
    kind: "openai_compat",
    baseUrl: "https://local.example.test/v1",
  });
  respondWith((url) => (url.startsWith("https://local.") ? modelsResponse(["gpt-4o"]) : modelsResponse(["openai/gpt-4o"])));
  await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(
    db.deployments.map((d) => [d.groupAlias, d.providerId, d.model]),
    [["gpt-4o", router.id, "openai/gpt-4o"]],
  );
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.source, "route");
  assert.equal(db.entries.get(`${local.id}|gpt-4o`)?.alias, "gpt-4o");
  assert.notEqual(db.entries.get(`${local.id}|gpt-4o`)?.source, "route");
  assert.ok(db.audit.some((a) => a.action === "catalog.auto_route"));

  db.deployments = [];
  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(db.deployments.length, 0);
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.alias, "gpt-4o");
});

test("Jev groups differently named models on its own OpenRouter key", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-jev" } };
  db.groups.push({
    alias: "llama-3.3-70b-instruct",
    vendor: "meta-llama",
    displayName: "Llama 3.3 70B Instruct",
    autoRoutes: true,
    enabled: true,
  });
  const groq = seedProvider([], { name: "Groq", kind: "openai_compat", baseUrl: "https://groq.example.test/v1" });
  let jevBody: Record<string, unknown> = {};
  respondWith((url) => {
    if (url.endsWith("/systemone")) {
      jevBody = JSON.parse(String(calls.at(-1)?.init?.body));
      return Response.json({
        model: "typesafe/jev-1.13",
        answers: {
          same_model: {
            type: "choice",
            choice: "llama-3.3-70b-instruct",
            confidence: 0.9,
            probabilities: { "llama-3.3-70b-instruct": 0.96, none: 0.04 },
          },
        },
        usage: { input_tokens: 120, output_tokens: 0, cost: 0.000005 },
      });
    }
    return modelsResponse(["llama-3.3-70b-versatile"]);
  });
  const { state } = await refreshCatalog({ actor: "worker", force: true });
  const jevCall = calls.find((call) => call.url.endsWith("/systemone"));
  assert.equal(jevCall?.url, "https://openrouter.ai/api/v1/systemone");
  assert.equal((jevCall!.init!.headers as Record<string, string>).Authorization, "Bearer sk-or-jev");
  assert.equal(jevBody.model, "jev-latest");
  assert.deepEqual(Object.keys((jevBody.questions as { same_model: { criteria: object } }).same_model.criteria), [
    "llama-3.3-70b-instruct",
    "none",
  ]);
  const entry = db.entries.get(`${groq.id}|llama-3.3-70b-versatile`);
  assert.equal(entry?.alias, "llama-3.3-70b-instruct");
  assert.equal(entry?.source, "jev");
  assert.equal(entry?.confidence, 0.96);
  assert.ok(entry?.classifiedAt);
  assert.equal(db.deployments.length, 0);
  const { settings, ...jev } = state!.jev;
  assert.deepEqual(jev, { configured: true, asked: 1, matched: 1, pending: 0, cost: 0.000005, error: "" });
  assert.match(settings, /^[0-9a-f]{16}$/);

  const asked = calls.filter((call) => call.url.endsWith("/systemone")).length;
  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(calls.filter((call) => call.url.endsWith("/systemone")).length, asked);
  assert.equal(db.entries.get(`${groq.id}|llama-3.3-70b-versatile`)?.source, "jev");
});

test("Jev asks a custom System One endpoint without a key and without OpenRouter attribution", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  db.enterprise = {
    catalog_jev: { enabled: true, model: "acme/decider-2", api_key: "", base_url: "https://jev.example.test/api" },
  };
  db.groups.push({
    alias: "llama-3.3-70b-instruct",
    vendor: "meta-llama",
    displayName: "Llama 3.3 70B Instruct",
    autoRoutes: true,
    enabled: true,
  });
  const groq = seedProvider([], { name: "Groq", kind: "openai_compat", baseUrl: "https://groq.example.test/v1" });
  respondWith((url) =>
    url.endsWith("/systemone")
      ? Response.json({
          answers: {
            same_model: { type: "choice", choice: "llama-3.3-70b-instruct", probabilities: { "llama-3.3-70b-instruct": 0.93 } },
          },
        })
      : modelsResponse(["llama-3.3-70b-versatile"]),
  );
  const { state } = await refreshCatalog({ actor: "worker", force: true });
  const jevCall = calls.find((call) => call.url.endsWith("/systemone"));
  assert.equal(jevCall?.url, "https://jev.example.test/api/v1/systemone");
  const headers = jevCall?.init?.headers as Record<string, string>;
  assert.equal(headers.Authorization, undefined);
  assert.equal(headers["HTTP-Referer"], undefined);
  assert.equal(JSON.parse(String(jevCall?.init?.body)).model, "acme/decider-2");
  assert.equal(db.entries.get(`${groq.id}|llama-3.3-70b-versatile`)?.alias, "llama-3.3-70b-instruct");
  assert.equal(state?.jev.configured, true);
  assert.equal(state?.jev.matched, 1);
});

test("a rejected Jev key stops the run and is reported", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-bad" } };
  db.groups.push({ alias: "llama-3.3-70b-instruct", vendor: "", displayName: "", autoRoutes: false, enabled: true });
  seedProvider([], { name: "Groq", kind: "openai_compat", baseUrl: "https://groq.example.test/v1" });
  respondWith((url) => (url.endsWith("/systemone") ? new Response("{}", { status: 401 }) : modelsResponse(["llama-3.3-70b-versatile"])));
  const { state } = await refreshCatalog({ actor: "worker", force: true });
  assert.equal(state?.jev.error, "JEV_AUTH");
  assert.equal(state?.jev.pending, 1);
  assert.equal([...db.entries.values()][0]?.classifiedAt, null);
});

test("turning a provider off removes its route and keeps it off across refreshes", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const { setEntryActive, setGroupActive } = await import("@/lib/gateway/catalog/catalog-routes");
  const router = seedProvider([], { name: "OpenRouter" });
  respondWith(() => modelsResponse(["openai/gpt-4o", "openai/gpt-4o:free"]));
  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o:free`)?.alias, "gpt-4o:free");

  await setGroupActive("user-1", "gpt-4o", true);
  assert.deepEqual(
    db.groups.map((g) => [g.alias, g.vendor, g.autoRoutes]),
    [["gpt-4o", "openai", null]],
  );
  assert.deepEqual(
    db.deployments.map((d) => d.model),
    ["openai/gpt-4o"],
  );

  await setEntryActive("user-1", { providerId: router.id, upstreamId: "openai/gpt-4o" }, false);
  assert.equal(db.deployments.length, 0);
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.disabled, true);
  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(db.deployments.length, 0);
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.alias, "gpt-4o");

  await setEntryActive("user-1", { providerId: router.id, upstreamId: "openai/gpt-4o" }, true);
  assert.deepEqual(
    db.deployments.map((d) => d.model),
    ["openai/gpt-4o"],
  );
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.disabled, false);

  await setGroupActive("user-1", "gpt-4o", false);
  assert.equal(db.groups[0]?.enabled, false);
});

test("moving a provider model to another alias carries its active route along", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const { assignEntry, setEntryActive } = await import("@/lib/gateway/catalog/catalog-routes");
  const router = seedProvider([], { name: "OpenRouter" });
  respondWith(() => modelsResponse(["openai/gpt-4o"]));
  await refreshCatalog({ actor: "worker", force: true });
  const ref = { providerId: router.id, upstreamId: "openai/gpt-4o" };
  await setEntryActive("user-1", ref, true);
  assert.deepEqual(
    db.deployments.map((d) => d.groupAlias),
    ["gpt-4o"],
  );

  await assignEntry("user-1", ref, "chat-default");
  assert.deepEqual(
    db.deployments.map((d) => [d.groupAlias, d.model]),
    [["chat-default", "openai/gpt-4o"]],
  );
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.alias, "chat-default");
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.source, "route");
  await assert.rejects(assignEntry("user-1", ref, "auto"), { message: "ALIAS_RESERVED" });

  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.alias, "chat-default");
});

test("the global default decides for aliases without their own automatic routing setting", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  db.groups.push(
    { alias: "gpt-4o", vendor: "openai", displayName: "", autoRoutes: null, enabled: true },
    { alias: "grok-4", vendor: "xai", displayName: "", autoRoutes: false, enabled: true },
  );
  const router = seedProvider([], { name: "OpenRouter" });
  respondWith(() => modelsResponse(["openai/gpt-4o", "x-ai/grok-4"]));
  db.enterprise = { catalog_auto_routes: false };
  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(db.deployments.length, 0);

  db.entries.clear();
  db.enterprise = {};
  await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(
    db.deployments.map((d) => [d.groupAlias, d.providerId]),
    [["gpt-4o", router.id]],
  );
});

test("worker schedules the model catalog every two hours with a deduplicated boot run", async () => {
  const source = await readFile(path.join(root, "src/worker/schedules.ts"), "utf8");
  assert.match(source, /MODEL_SYNC_INTERVAL_MS = 7_200_000/);
  assert.match(source, /getModelsQueue\(\)/);
  assert.match(source, /deduplication: \{ id: "model-sync-boot"/);
  const boot = await readFile(path.join(root, "src/worker/boot.ts"), "utf8");
  assert.match(boot, /import\("\.\/model-sync"\)/);
  assert.match(boot, /MODEL_SYNC_TICK_MS = 7_200_000/);
  assert.match(boot, /clearInterval\(g\.__llmhubModelSyncTimer\)/);
});

test("provider discovery in the console runs the shared refresh as the signed-in user", async () => {
  const { runAsPrincipal } = await import("@/lib/auth/delegation");
  const { discoverProvider } = await import("@/lib/providers/connections");
  const admin: AuthenticatedSession = {
    error: false,
    sessionId: "s1",
    user: { id: "admin-1", username: "admin", orgId: null } as AuthenticatedSession["user"],
    isOwner: true,
    role: null,
    permissions: ["providers:manage"],
    secondFactor: "TOTP",
    ipAddress: null,
    userAgent: null,
  };
  const row = seedProvider([]);
  respondWith(() => modelsResponse(["openai/gpt-x", "anthropic/claude-x"]));
  const first = await runAsPrincipal(admin, () => discoverProvider(row.id));
  assert.deepEqual(
    first.models.map((candidate) => candidate.id),
    ["openai/gpt-x", "anthropic/claude-x"],
  );
  assert.deepEqual(
    calls.map((call) => call.url),
    [
      "https://openrouter.ai/api/v1/models?output_modalities=text,decisions,image,audio,speech,transcription,video,rerank",
      "https://openrouter.ai/api/v1/embeddings/models",
    ],
  );
  assert.equal((calls[0].init!.headers as Record<string, string>)["X-Title"], "LLM Hub");
  assert.equal((db.providers.get(row.id)!.discovered as DiscoveredModel[]).length, 2);
  assert.deepEqual(
    db.audit.map((entry) => [entry.action, entry.actor]),
    [["provider.models_discovered", "admin-1"]],
  );
  await runAsPrincipal(admin, () => discoverProvider(row.id));
  assert.equal(calls.length, 4);
  assert.equal(db.audit.length, 1);
});

function jevAnswer(choice: string, probability: number) {
  return Response.json({
    answers: { same_model: { type: "choice", choice, probabilities: { [choice]: probability } } },
    usage: { cost: 0.00001 },
  });
}

function catalogTimers() {
  return (globalThis as GlobalWithWorkerBoot).__llmhubCatalogTimers ?? new Map();
}

test("Jev splits a long candidate list into rounds and lets the round winners compete", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-jev" } };
  const suffixes = ["base", "chat", "deep", "fast", "instruct", "lite", "max", "mini", "nano", "plus", "pro", "turbo"];
  for (const suffix of suffixes) {
    db.groups.push({ alias: `llama-3.3-70b-${suffix}`, vendor: "", displayName: "", autoRoutes: false, enabled: true });
  }
  const groq = seedProvider([], { name: "Groq", kind: "openai_compat", baseUrl: "https://groq.example.test/v1" });
  const rounds: string[][] = [];
  respondWith((url) => {
    if (!url.endsWith("/systemone")) return modelsResponse(["llama-3.3-70b-versatile"]);
    const body = JSON.parse(String(calls.at(-1)?.init?.body));
    const offered = Object.keys(body.questions.same_model.criteria).filter((alias) => alias !== "none");
    rounds.push(offered);
    if (offered.includes("llama-3.3-70b-instruct")) {
      return jevAnswer("llama-3.3-70b-instruct", offered.length === 2 ? 0.95 : 0.8);
    }
    return jevAnswer(offered[0]!, 0.7);
  });
  const { state } = await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(
    rounds.map((offered) => offered.length),
    [8, 4, 2],
  );
  assert.deepEqual(rounds[2], ["llama-3.3-70b-instruct", "llama-3.3-70b-nano"]);
  const entry = db.entries.get(`${groq.id}|llama-3.3-70b-versatile`);
  assert.equal(entry?.alias, "llama-3.3-70b-instruct");
  assert.equal(entry?.confidence, 0.95);
  assert.equal(state?.jev.asked, 1);
  assert.ok(Math.abs((state?.jev.cost ?? 0) - 0.00003) < 1e-12);
});

test("provider price changes reach routes that used the list price and spare custom prices", async () => {
  const { refreshProviderModels } = await load();
  const priced = { costInputPer1k: 0.001, costOutputPer1k: 0.001, priceSource: "provider" };
  const row = seedProvider([model("openai/gpt-4o", priced)]);
  db.deployments.push(
    { id: "d1", groupAlias: "gpt-4o", model: "openai/gpt-4o", providerId: row.id, costInput: "0.001", costOutput: "0.001" },
    { id: "d2", groupAlias: "gpt-4o-deal", model: "openai/gpt-4o", providerId: row.id, costInput: "0.0005", costOutput: "0.0005" },
  );
  respondWith(() => modelsResponse(["openai/gpt-4o"], { "openai/gpt-4o": "0.000002" }));
  await refreshProviderModels(row, "worker");
  assert.deepEqual(
    db.deployments.map((d) => [d.id, Number(d.costInput), Number(d.costOutput)]),
    [
      ["d1", 0.002, 0.002],
      ["d2", 0.0005, 0.0005],
    ],
  );
  assert.deepEqual(JSON.parse(db.audit.at(-1)!.afterJson).repricedRoutes, ["d1"]);
});

test("routes keep their price when the provider stops publishing one", async () => {
  const { followingRoutes } = await load();
  const routes = [{ id: "d1", model: "m", costInput: 0.001, costOutput: 0.002 }];
  assert.deepEqual(followingRoutes(routes, [{ id: "m", from: { in: 0.001, out: 0.002 }, to: { in: 0, out: 0 } }]), []);
  assert.deepEqual(followingRoutes(routes, [{ id: "m", from: { in: 0.0010000000000000002, out: 0.002 }, to: { in: 0.003, out: 0.004 } }]), [
    { id: "d1", model: "m", to: { in: 0.003, out: 0.004 } },
  ]);
});

test("a provider task fetches only that provider and keeps the regular refresh schedule", async () => {
  const { runModelSync } = await import("@/worker/model-sync");
  seedProvider([model("a")], { name: "First", baseUrl: "https://first.example.test/v1" });
  respondWith((url) => (url.startsWith("https://first.") ? new Response("{}", { status: 503 }) : modelsResponse(["a"])));
  await runModelSync();
  const before = JSON.parse(db.settings.get("model_catalog_state")!);

  const second = seedProvider([], { name: "Second", baseUrl: "https://second.example.test/v1" });
  calls = [];
  respondWith(() => modelsResponse(["openai/gpt-4o"]));
  const result = await runModelSync({ task: "provider", providerId: second.id });
  assert.deepEqual(
    calls.map((call) => call.url),
    [
      "https://second.example.test/v1/models?output_modalities=text,decisions,image,audio,speech,transcription,video,rerank",
      "https://second.example.test/v1/embeddings/models",
    ],
  );
  const after = JSON.parse(db.settings.get("model_catalog_state")!);
  assert.equal(after.refreshedAt, before.refreshedAt);
  assert.equal(after.providers, 2);
  assert.deepEqual(
    after.failed.map((row: { name: string }) => row.name),
    ["First"],
  );
  assert.ok(db.entries.has(`${second.id}|openai/gpt-4o`));
  assert.equal(result.skipped, false);

  db.settings.set("model_catalog_lock", String(Date.now() + 60_000));
  await assert.rejects(runModelSync({ task: "provider", providerId: second.id }), { message: "CATALOG_BUSY" });
});

test("Jev works through long lists in steps and stops on a rejected key", async () => {
  const { jevFollowUpDelay, JEV_STEP_DELAY_MS, JEV_RATE_LIMIT_DELAY_MS, stopLocalCatalogTasks } =
    await import("@/lib/gateway/catalog/catalog-tasks");
  const { runModelSync } = await import("@/worker/model-sync");
  const jev = (extra: Record<string, unknown>) =>
    ({ jev: { configured: true, asked: 100, matched: 0, pending: 5, cost: 0, error: "", ...extra } }) as Parameters<typeof jevFollowUpDelay>[0];
  assert.equal(jevFollowUpDelay(jev({})), JEV_STEP_DELAY_MS);
  assert.equal(jevFollowUpDelay(jev({ error: "JEV_RATE_LIMITED" })), JEV_RATE_LIMIT_DELAY_MS);
  assert.equal(jevFollowUpDelay(jev({ error: "JEV_CREDITS" })), null);
  assert.equal(jevFollowUpDelay(jev({ asked: 0, error: "JEV_FAILED" })), null);
  assert.equal(jevFollowUpDelay(jev({ pending: 0 })), null);

  db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-jev" } };
  db.groups.push({ alias: "llama-3.3-70b-instruct", vendor: "", displayName: "", autoRoutes: false, enabled: true });
  seedProvider([], { name: "Groq", kind: "openai_compat", baseUrl: "https://groq.example.test/v1" });
  const ids = Array.from({ length: 101 }, (_, n) => `llama-3.3-70b-v${n}`);
  respondWith((url) => (url.endsWith("/systemone") ? jevAnswer("none", 0.9) : modelsResponse(ids)));
  try {
    await runModelSync();
    const state = JSON.parse(db.settings.get("model_catalog_state")!);
    assert.deepEqual([state.jev.asked, state.jev.pending], [100, 1]);
    assert.ok(catalogTimers().has("catalog-rebuild"));
  } finally {
    stopLocalCatalogTasks();
  }
  assert.equal(catalogTimers().size, 0);
});

test("only plain catalog groups disappear with their last provider", async () => {
  const { catalogOwnedGroups } = await import("@/lib/providers/provider-removal");
  const plain = {
    enabled: true,
    billingMode: "routed",
    overflowGroup: "",
    fallbackGroups: [],
    autoRoutes: null,
    mergeSystemMessages: false,
    sessionAffinity: false,
    priceWindows: 0,
  };
  assert.deepEqual(
    catalogOwnedGroups(
      [
        { alias: "gpt-4o", ...plain },
        { alias: "fallback-target", ...plain },
        { alias: "custom-price", ...plain, billingMode: "custom" },
        { alias: "pinned", ...plain, autoRoutes: true },
        { alias: "merged-system", ...plain, mergeSystemMessages: true },
        { alias: "sticky-replicas", ...plain, sessionAffinity: true },
        { alias: "paused", ...plain, enabled: false },
        { alias: "with-fallback", ...plain, fallbackGroups: ["gpt-4o"] },
        { alias: "windowed", ...plain, priceWindows: 1 },
      ],
      new Set(["fallback-target"]),
    ),
    ["gpt-4o"],
  );
});

test("a rejected Jev key stays visible until the key changes, then Jev runs again", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const { loadCatalogView } = await import("@/lib/gateway/catalog/catalog-view");
  const { stopLocalCatalogTasks } = await import("@/lib/gateway/catalog/catalog-tasks");
  db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-bad" } };
  db.groups.push({ alias: "llama-3.3-70b-instruct", vendor: "", displayName: "", autoRoutes: false, enabled: true });
  seedProvider([], { name: "Groq", kind: "openai_compat", baseUrl: "https://groq.example.test/v1" });
  respondWith((url) => (url.endsWith("/systemone") ? new Response("{}", { status: 401 }) : modelsResponse(["llama-3.3-70b-versatile"])));
  await refreshCatalog({ actor: "worker", force: true });
  try {
    assert.equal((await loadCatalogView()).state?.jev.error, "JEV_AUTH");
    assert.equal(catalogTimers().size, 0);

    db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-fixed" } };
    assert.equal((await loadCatalogView()).state?.jev.error, "");
    assert.ok(catalogTimers().has("catalog-rebuild"));
  } finally {
    stopLocalCatalogTasks();
  }
});

test("a provider that turns new models on routes them on every refresh, own servers included", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const { setEntryActive } = await import("@/lib/gateway/catalog/catalog-routes");
  db.enterprise = { catalog_auto_routes: false };
  db.groups.push(
    { alias: "gpt-4o", vendor: "", displayName: "", autoRoutes: null, enabled: true },
    { alias: "grok-4", vendor: "", displayName: "", autoRoutes: false, enabled: true },
  );
  const local = seedProvider([], {
    name: "Local",
    kind: "openai_compat",
    baseUrl: "https://local.example.test/v1",
    newModels: "active",
  });
  respondWith(() => modelsResponse(["gpt-4o", "grok-4", "qwen3-coder"]));
  await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(
    db.deployments.map((d) => [d.groupAlias, d.providerId, d.model]),
    [
      ["gpt-4o", local.id, "gpt-4o"],
      ["qwen3-coder", local.id, "qwen3-coder"],
    ],
  );
  assert.equal(db.groups.find((g) => g.alias === "qwen3-coder")?.enabled, true);
  assert.equal(db.entries.get(`${local.id}|grok-4`)?.source, "rule");
  assert.ok(db.audit.some((a) => a.action === "catalog.auto_route"));

  await setEntryActive("user-1", { providerId: local.id, upstreamId: "qwen3-coder" }, false);
  respondWith(() => modelsResponse(["gpt-4o", "grok-4", "qwen3-coder", "qwen3-max"]));
  await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(
    db.deployments.map((d) => d.model),
    ["gpt-4o", "qwen3-max"],
  );
  assert.equal(db.entries.get(`${local.id}|qwen3-coder`)?.disabled, true);
});

test("a provider that adds new models turned off keeps them out of aliases that take in new providers", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const { setEntryActive } = await import("@/lib/gateway/catalog/catalog-routes");
  db.groups.push({ alias: "gpt-4o", vendor: "openai", displayName: "", autoRoutes: true, enabled: true });
  const router = seedProvider([], { name: "OpenRouter", newModels: "disabled" });
  respondWith(() => modelsResponse(["openai/gpt-4o", "openai/gpt-5"]));
  await refreshCatalog({ actor: "worker", force: true });
  assert.equal(db.deployments.length, 0);
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.disabled, true);
  assert.equal(db.entries.get(`${router.id}|openai/gpt-5`)?.disabled, true);

  await setEntryActive("user-1", { providerId: router.id, upstreamId: "openai/gpt-4o" }, true);
  await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(
    db.deployments.map((d) => d.model),
    ["openai/gpt-4o"],
  );
  assert.equal(db.entries.get(`${router.id}|openai/gpt-4o`)?.disabled, false);
  assert.equal(db.entries.get(`${router.id}|openai/gpt-5`)?.disabled, true);
});

test("a provider that turns new models on waits for Jev before routing a model Jev still has to place", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-bad" } };
  db.groups.push({ alias: "llama-3.3-70b-instruct", vendor: "", displayName: "", autoRoutes: null, enabled: true });
  const groq = seedProvider([], {
    name: "Groq",
    kind: "openai_compat",
    baseUrl: "https://groq.example.test/v1",
    newModels: "active",
  });
  let jevAnswers = false;
  respondWith((url) => {
    if (!url.endsWith("/systemone")) return modelsResponse(["llama-3.3-70b-versatile", "whisper-large-v3"]);
    return jevAnswers ? jevAnswer("llama-3.3-70b-instruct", 0.96) : new Response("{}", { status: 401 });
  });
  const { state } = await refreshCatalog({ actor: "worker", force: true });
  assert.equal(state?.jev.error, "JEV_AUTH");
  assert.deepEqual(
    db.deployments.map((d) => [d.groupAlias, d.model]),
    [["whisper-large-v3", "whisper-large-v3"]],
  );
  assert.equal(db.entries.get(`${groq.id}|llama-3.3-70b-versatile`)?.source, "");

  db.enterprise = { catalog_jev: { enabled: true, model: "jev-latest", api_key: "sk-or-jev" } };
  jevAnswers = true;
  await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(
    db.deployments.map((d) => [d.groupAlias, d.model]),
    [
      ["whisper-large-v3", "whisper-large-v3"],
      ["llama-3.3-70b-instruct", "llama-3.3-70b-versatile"],
    ],
  );
  assert.equal(db.entries.get(`${groq.id}|llama-3.3-70b-versatile`)?.source, "route");
});

test("the OpenRouter catalog routes Jev and other decision models with their full upstream ids", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  seedProvider([], { newModels: "active" });
  respondWith((url) =>
    new URL(url).searchParams.get("output_modalities")?.startsWith("text,decisions")
      ? modelsResponse(["openai/gpt-4o", "~typesafe/jev-latest", "cloudflare/clef-flash"])
      : modelsResponse([]),
  );
  await refreshCatalog({ actor: "worker", force: true });
  assert.deepEqual(Object.fromEntries(db.deployments.map((route) => [route.groupAlias, route.model])), {
    "gpt-4o": "openai/gpt-4o",
    "jev-latest": "~typesafe/jev-latest",
    "clef-flash": "cloudflare/clef-flash",
  });
});

test("OpenRouter discovery adds the models of its separate embeddings list", async () => {
  const { refreshProviderModels } = await load();
  const row = seedProvider([]);
  respondWith((url) =>
    url.endsWith("/embeddings/models")
      ? modelsResponse(["openai/text-embedding-3-small", "openai/gpt-4o"], { "openai/text-embedding-3-small": "0.00000002" })
      : modelsResponse(["openai/gpt-4o"]),
  );
  const { provider } = await refreshProviderModels(row, "worker");
  assert.deepEqual(
    calls.map((call) => call.url),
    [
      "https://openrouter.ai/api/v1/models?output_modalities=text,decisions,image,audio,speech,transcription,video,rerank",
      "https://openrouter.ai/api/v1/embeddings/models",
    ],
  );
  assert.equal((calls[1].init!.headers as Record<string, string>).Authorization, "Bearer sk-test");
  const models = provider.discovered as DiscoveredModel[];
  assert.deepEqual(
    models.map((item) => item.id),
    ["openai/gpt-4o", "openai/text-embedding-3-small"],
  );
  assert.equal(models[1].costInputPer1k, 0.00002);
});

test("OpenRouter discovery keeps known embedding models when only the embeddings list fails", async () => {
  const { refreshProviderModels } = await load();
  const row = seedProvider([model("openai/gpt-4o"), model("openai/text-embedding-3-small"), model("openai/gpt-old")], {
    kind: "openrouter_eu",
    baseUrl: "https://eu.openrouter.ai/api/v1",
  });
  respondWith((url) =>
    url.endsWith("/embeddings/models") ? new Response("{}", { status: 502 }) : modelsResponse(["openai/gpt-4o", "liquid/d1.2"]),
  );
  const { provider, diff } = await refreshProviderModels(row, "worker");
  assert.equal(
    calls[0].url,
    "https://eu.openrouter.ai/api/v1/models?output_modalities=text,decisions,image,audio,speech,transcription,video,rerank",
  );
  assert.equal(calls[1].url, "https://eu.openrouter.ai/api/v1/embeddings/models");
  assert.deepEqual(
    (provider.discovered as DiscoveredModel[]).map((item) => item.id),
    ["openai/gpt-4o", "liquid/d1.2", "openai/text-embedding-3-small"],
  );
  assert.deepEqual(diff.removed, ["openai/gpt-old"]);
});

const LISTED_MEDIA = {
  "": [
    { id: "acme/chat", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, supported_parameters: ["tools"] },
    { id: "acme/speaker", architecture: { input_modalities: ["text"], output_modalities: ["speech"] }, supported_voices: ["Kore"] },
    { id: "acme/motion", architecture: { input_modalities: ["text"], output_modalities: ["video"] } },
  ],
  "/audio/speech": [
    { id: "acme/speaker", output_modalities: [{ type: "speech", supported_parameters: { response_format: { values: ["pcm", "wav"] } } }] },
  ],
  "/videos": [{ id: "acme/motion", supported_durations: [4, 8] }],
  "/embeddings": [],
} as Record<string, unknown[]>;

function answerMedia(failing: string[] = []) {
  respondWith((url) => {
    const listing = new URL(url).pathname.replace(/^\/api\/v1/, "").replace(/\/models$/, "");
    if (failing.includes(listing)) return new Response("{}", { status: 502 });
    return Response.json({ data: LISTED_MEDIA[listing] });
  });
}

test("OpenRouter discovery stores capabilities, asks only for media lists it needs, and settles after one change", async () => {
  const { refreshProviderModels } = await load();
  answerMedia();
  const { provider, diff } = await refreshProviderModels(seedProvider([]), "worker");
  assert.equal(diff.changed, true);
  assert.deepEqual(calls.map((call) => new URL(call.url).pathname).sort(), [
    "/api/v1/audio/speech/models",
    "/api/v1/embeddings/models",
    "/api/v1/models",
    "/api/v1/videos/models",
  ]);
  assert.ok(calls.every((call) => (call.init!.headers as Record<string, string>).Authorization === "Bearer sk-test"));
  const [chat, speaker, motion] = provider.discovered as DiscoveredModel[];
  assert.deepEqual([chat!.parameters, chat!.media], [["tools"], undefined]);
  assert.deepEqual([speaker!.voices, speaker!.media], [["Kore"], { formats: ["pcm", "wav"] }]);
  assert.deepEqual(motion!.media, { durations: [4, 8] });
  assert.equal((await refreshProviderModels(provider, "worker")).diff.changed, false);
});

test("a failing media list keeps the import and the details known before", async () => {
  const { refreshProviderModels } = await load();
  const known = { outputModalities: ["speech"], media: { formats: ["wav"] } };
  answerMedia(["/audio/speech", "/videos"]);
  const { provider } = await refreshProviderModels(seedProvider([model("acme/speaker", known)]), "worker");
  const [chat, speaker, motion] = provider.discovered as DiscoveredModel[];
  assert.equal(chat!.id, "acme/chat");
  assert.deepEqual(speaker!.media, { formats: ["wav"] });
  assert.deepEqual([motion!.id, motion!.media], ["acme/motion", undefined]);
});

test("the catalog shows reported capabilities per model and updates rows stored without them", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const { loadCatalogView } = await import("@/lib/gateway/catalog/catalog-view");
  seedProvider([model("acme/chat"), model("acme/speaker"), model("acme/motion")], { name: "OpenRouter" });
  answerMedia();
  await refreshCatalog({ actor: "worker", force: true });
  const families = Object.fromEntries((await loadCatalogView()).families.map((item) => [item.family, item.variants[0]!]));
  assert.deepEqual(families.chat!.capabilities, { reported: ["text", "tools"], guessed: [] });
  assert.deepEqual(families.speaker!.capabilities, { reported: ["speech"], guessed: [] });
  assert.deepEqual([families.speaker!.details?.voices, families.speaker!.details?.media.formats], [["Kore"], ["pcm", "wav"]]);
  assert.deepEqual(families.motion!.details?.media.durations, [4, 8]);
});

test("the catalog lists embedding models and labels each model family with its role", async () => {
  const { refreshCatalog } = await import("@/lib/gateway/catalog/catalog-sync");
  const { loadCatalogView } = await import("@/lib/gateway/catalog/catalog-view");
  seedProvider([], { name: "OpenRouter" });
  respondWith((url) =>
    url.endsWith("/embeddings/models")
      ? modelsResponse(["openai/text-embedding-3-small", "sentence-transformers/all-minilm-l6-v2"])
      : modelsResponse(["openai/gpt-4o"]),
  );
  await refreshCatalog({ actor: "worker", force: true });
  const roles = Object.fromEntries((await loadCatalogView()).families.map((family) => [family.family, family.role]));
  assert.deepEqual(roles, {
    "all-minilm-l6-v2": "embedding",
    "gpt-4o": "chat",
    "text-embedding-3-small": "embedding",
  });
});
