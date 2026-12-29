import { APP_API_CATALOG } from "@/lib/app-api/catalog";
import { APP_API_PREFIX, gatewayPath, MANAGEMENT_PREFIX } from "@/lib/gateway/api-paths";
import { ANTHROPIC_VERSION_2023, ANTHROPIC_VERSION_2026 } from "@/lib/gateway/protocols/anthropic-version";
import { SYSTEM_ONE_OPT_INS } from "@/lib/gateway/protocols/systemone-headers";
import type { OpenApiHeader, OpenApiMethod, OpenApiPath, TryTarget } from "@/types/api-ref";

export const ANTHROPIC_VERSION = ANTHROPIC_VERSION_2026;
export const ANTHROPIC_LEGACY_VERSION = ANTHROPIC_VERSION_2023;

const SESSION_AFFINITY_HEADERS: readonly OpenApiHeader[] = [
  { name: "x-session-affinity", direction: "request" },
  { name: "x-llmhub-deployment", direction: "response" },
];

export const OPENAPI_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const satisfies readonly OpenApiMethod[];

function isOpenApiMethod(value: string): value is OpenApiMethod {
  return (OPENAPI_METHODS as readonly string[]).includes(value);
}

export function openApiPathParams(path: string): string[] {
  return [...path.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1]!);
}

function fillOpenApiPath(path: string, params: Record<string, string>): string {
  return path.replace(/\{([A-Za-z0-9_]+)\}/g, (_, name: string) => {
    const value = params[name]?.trim() ?? "";
    return value ? encodeURIComponent(value) : `{${name}}`;
  });
}

export function resolveTryTarget(method: string, templatePath: string, params: Record<string, string>): TryTarget {
  if (!isOpenApiMethod(method)) return { ok: false, error: "UNKNOWN_ENDPOINT" };
  const spec = OPENAPI_PATHS.find((row) => row.method === method && row.path === templatePath);
  if (!spec || spec.style === "management" || spec.style === "app") return { ok: false, error: "UNKNOWN_ENDPOINT" };
  const filled: Record<string, string> = {};
  for (const name of openApiPathParams(spec.path)) {
    const value = params[name]?.trim() ?? "";
    if (!value) return { ok: false, error: "MISSING_PARAM" };
    filled[name] = value;
  }
  const path = fillOpenApiPath(spec.path, filled);
  if (path.includes("{") || !gatewayPath(path).startsWith("/v1/") || path.includes("..") || path.includes("//")) {
    return { ok: false, error: "MISSING_PARAM" };
  }
  return { ok: true, method: spec.method, path };
}

export function exampleRequestBody(method: OpenApiMethod, path: string, model: string): string | null {
  if (method === "GET" || method === "DELETE") return null;
  const alias = model.trim() || "my-alias";
  const examples: Record<string, unknown> = {
    "/v1/chat/completions": {
      model: alias,
      messages: [{ role: "user", content: "Hello" }],
      stream: false,
    },
    "/v1/completions": { model: alias, prompt: "Hello", stream: false },
    "/v1/embeddings": { model: alias, input: "Hello" },
    "/v1/mcp/{serverId}": { jsonrpc: "2.0", id: 1, method: "tools/list" },
    "/v1/mcp/{serverId}/{instance}": { jsonrpc: "2.0", id: 1, method: "tools/list" },
    "/v1/mcpkb": { jsonrpc: "2.0", id: 1, method: "tools/list" },
    "/v1/mcpkb/{storeId}": { jsonrpc: "2.0", id: 1, method: "tools/list" },
    "/v1/mcpsys": { jsonrpc: "2.0", id: 1, method: "tools/list" },
    "/v1/rerank": {
      model: alias,
      query: "How do I reset my password?",
      documents: ["Passwords are reset under Account > Security.", "Invoices are sent monthly."],
      top_n: 1,
    },
    "/v1/vector_stores": {
      name: "Support handbook",
      file_ids: ["file_id"],
      embedding_model: alias,
      expires_after: { anchor: "last_active_at", days: 30 },
    },
    "/v1/vector_stores/{id}": { name: "Support handbook", metadata: { team: "support" } },
    "/v1/vector_stores/{id}/search": {
      query: "How do I reset my password?",
      max_num_results: 5,
      filters: { type: "eq", key: "category", value: "faq" },
      ranking_options: { ranker: "auto", score_threshold: 0.2 },
    },
    "/v1/vector_stores/{id}/files": { file_id: "file_id", attributes: { category: "faq" } },
    "/v1/vector_stores/{id}/files/{file_id}": { attributes: { category: "faq", year: 2026 } },
    "/v1/vector_stores/{id}/file_batches": {
      file_ids: ["file_id"],
      chunking_strategy: { type: "static", static: { max_chunk_size_tokens: 800, chunk_overlap_tokens: 400 } },
    },
    "/v1/files": {
      filename: "notes.txt",
      purpose: "assistants",
      content_b64: "",
    },
    "/v1/batches": {
      input_file_id: "file_id",
      endpoint: "/v1/chat/completions",
      completion_window: "24h",
    },
    "/v1/images/generations": { model: alias, prompt: "A red circle" },
    "/v1/images/edits": { model: alias, prompt: "Add a hat" },
    "/v1/images/variations": { model: alias },
    "/v1/audio/speech": {
      model: alias,
      input: "Hello from LLM Hub",
      voice: "alloy",
    },
    "/v1/audio/transcriptions": { model: alias, filename: "audio.wav" },
    "/v1/audio/translations": { model: alias, filename: "audio.wav" },
    "/v1/videos": { model: alias, prompt: "A slow pan across a desk" },
    "/v1/videos/{id}/remix": { prompt: "Make it dusk" },
    "/v1/responses": { model: alias, input: "Hello" },
    "/v1/responses/input_tokens": { model: alias, input: "Hello" },
    "/v1/messages": {
      model: alias,
      max_tokens: 256,
      messages: [{ role: "user", content: "Hello" }],
    },
    "/v1/messages/count_tokens": {
      model: alias,
      messages: [{ role: "user", content: "Hello" }],
    },
    "/v1/systemone": {
      model: alias,
      state: "I was charged twice. Please help.",
      questions: {
        billing: { type: "noul", instructions: "Is this message about billing?" },
        tone: { type: "choice", instructions: "What is the tone?", criteria: { calm: "Neutral request", angry: "Expresses frustration" } },
      },
    },
    "/v1/moderations": { model: alias, input: "Hello" },
    "/v1/ocr": { model: alias, image: { url: "https://example.com/image.png" } },
    "/api/mgmt/keys": { alias: "ci-pipeline", project_id: "project_id", models: [alias], rpm_limit: 60, expires_in_days: 90 },
    "/api/mgmt/keys/{id}": {
      rpm_limit: 120,
      max_request_cost: 0.5,
      allowed_endpoints: ["embeddings"],
      access_windows: [{ days: ["mon", "tue", "wed", "thu", "fri"], start: "07:00", end: "19:00" }],
      access_time_zone: "Europe/Berlin",
    },
    "/api/mgmt/keys/{id}/pause": { hours: 24 },
    "/api/mgmt/models": {
      alias: "my-new-alias",
      strategy: "least_inflight",
      deployments: [{ provider_id: "provider_id", model: "upstream-model-id" }],
    },
    "/api/mgmt/models/{alias}": { num_retries: 2 },
    "/api/mgmt/providers": { kind: "openai", name: "OpenAI", api_key: "" },
    "/api/mgmt/providers/{id}": { name: "OpenAI production" },
    "/api/mgmt/providers/{id}/import": { models: [], strategy: "cost_lowest" },
    "/api/mgmt/teams": { alias: "IT", org_id: "org_id", rpm_limit: 600 },
    "/api/mgmt/teams/{id}": { tpm_limit: 200000 },
    "/api/mgmt/teams/{id}/pause": { hours: 24 },
    "/api/mgmt/organizations": { alias: "acme" },
    "/api/mgmt/organizations/{id}": { alias: "acme-eu" },
    "/api/mgmt/organizations/{id}/pause": { hours: 0 },
    "/api/mgmt/projects": { alias: "chatbot", org_id: "org_id", team_id: "team_id", owner: "ops@example.com" },
    "/api/mgmt/projects/{id}": { owner: "ops@example.com" },
    "/api/mgmt/projects/{id}/pause": { hours: 1 },
    "/api/mgmt/members": { name: "Alex Example", org_id: "org_id", team_id: "team_id", email: "alex@example.com" },
    "/api/mgmt/members/{id}": { team_id: null, blocked: false },
    "/api/mgmt/members/{id}/pause": { hours: 168 },
    "/api/mgmt/budgets/alerts": { thresholds: [50, 80, 100] },
    "/api/mgmt/budgets/{entity_type}/{entity_id}": {
      max_budget: 250,
      budget_duration: "30d",
      budget_mode: "soft",
      overrun_percent: 10,
    },
    "/api/mgmt/budgets/{entity_type}/{entity_id}/temporary": { amount: 50, hours: 24 },
    "/api/mgmt/markups": { scope: "org", target_id: "org_id", model: "claude-*", percent: 15, note: "Contract 2026" },
    "/api/mgmt/markups/{id}": { percent: -5 },
  };
  const value = examples[gatewayPath(path)];
  if (value === undefined) return path.startsWith(`${MANAGEMENT_PREFIX}/`) ? null : "{\n  \n}";
  return JSON.stringify(value, null, 2);
}

const GATEWAY_PATHS: OpenApiPath[] = [
  {
    method: "POST",
    path: "/api/v1/chat/completions",
    summary: "Create a chat completion (assigned MCP tools and the file_search tool run on the hub)",
    style: "openai",
    headers: SESSION_AFFINITY_HEADERS,
  },
  { method: "POST", path: "/api/v1/completions", summary: "Create a text completion", style: "openai" },
  { method: "POST", path: "/api/v1/embeddings", summary: "Create embeddings", style: "openai" },
  { method: "POST", path: "/api/v1/rerank", summary: "Rerank documents by relevance to a query", style: "openai" },
  {
    method: "GET",
    path: "/api/v1/models",
    summary:
      "List models (output_modalities=image,audio,video,speech,transcription lists only media models; architecture, supported_parameters, and supported_voices appear where the provider reports them, and media models add media)",
    style: "dual",
  },
  {
    method: "GET",
    path: "/api/v1/models/{id}",
    summary: "Retrieve a model (media models add architecture and media: operations, endpoints, capabilities, pricing)",
    style: "dual",
  },
  { method: "GET", path: "/api/v1/files", summary: "List files", style: "openai" },
  { method: "POST", path: "/api/v1/files", summary: "Upload a file", style: "openai" },
  { method: "GET", path: "/api/v1/files/{id}", summary: "Retrieve a file", style: "openai" },
  { method: "DELETE", path: "/api/v1/files/{id}", summary: "Delete a file", style: "openai" },
  { method: "GET", path: "/api/v1/files/{id}/content", summary: "Download file content", style: "openai" },
  { method: "GET", path: "/api/v1/vector_stores", summary: "List vector stores", style: "openai" },
  { method: "POST", path: "/api/v1/vector_stores", summary: "Create a vector store", style: "openai" },
  { method: "GET", path: "/api/v1/vector_stores/{id}", summary: "Retrieve a vector store", style: "openai" },
  { method: "POST", path: "/api/v1/vector_stores/{id}", summary: "Modify a vector store", style: "openai" },
  { method: "DELETE", path: "/api/v1/vector_stores/{id}", summary: "Delete a vector store", style: "openai" },
  { method: "POST", path: "/api/v1/vector_stores/{id}/search", summary: "Search a vector store", style: "openai" },
  { method: "GET", path: "/api/v1/vector_stores/{id}/files", summary: "List vector store files", style: "openai" },
  { method: "POST", path: "/api/v1/vector_stores/{id}/files", summary: "Add a file to a vector store", style: "openai" },
  { method: "GET", path: "/api/v1/vector_stores/{id}/files/{file_id}", summary: "Retrieve a vector store file", style: "openai" },
  { method: "POST", path: "/api/v1/vector_stores/{id}/files/{file_id}", summary: "Update a vector store file's attributes", style: "openai" },
  { method: "DELETE", path: "/api/v1/vector_stores/{id}/files/{file_id}", summary: "Remove a file from a vector store", style: "openai" },
  {
    method: "GET",
    path: "/api/v1/vector_stores/{id}/files/{file_id}/content",
    summary: "Retrieve a vector store file's indexed chunks",
    style: "openai",
  },
  { method: "POST", path: "/api/v1/vector_stores/{id}/file_batches", summary: "Add a batch of files to a vector store", style: "openai" },
  { method: "GET", path: "/api/v1/vector_stores/{id}/file_batches/{batch_id}", summary: "Retrieve a vector store file batch", style: "openai" },
  {
    method: "POST",
    path: "/api/v1/vector_stores/{id}/file_batches/{batch_id}/cancel",
    summary: "Cancel a vector store file batch",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/vector_stores/{id}/file_batches/{batch_id}/files",
    summary: "List files in a vector store file batch",
    style: "openai",
  },
  { method: "GET", path: "/api/v1/batches", summary: "List batches", style: "openai" },
  { method: "POST", path: "/api/v1/batches", summary: "Create a batch", style: "openai" },
  { method: "GET", path: "/api/v1/batches/{id}", summary: "Retrieve a batch", style: "openai" },
  { method: "POST", path: "/api/v1/batches/{id}/cancel", summary: "Cancel a batch", style: "openai" },
  { method: "POST", path: "/api/v1/images/generations", summary: "Generate images", style: "openai" },
  { method: "POST", path: "/api/v1/images/edits", summary: "Edit an image", style: "openai" },
  { method: "POST", path: "/api/v1/images/variations", summary: "Create image variations", style: "openai" },
  { method: "POST", path: "/api/v1/audio/speech", summary: "Synthesize speech", style: "openai" },
  { method: "POST", path: "/api/v1/audio/transcriptions", summary: "Transcribe audio", style: "openai" },
  { method: "POST", path: "/api/v1/audio/translations", summary: "Translate audio into English", style: "openai" },
  { method: "GET", path: "/api/v1/videos", summary: "List videos", style: "openai" },
  { method: "POST", path: "/api/v1/videos", summary: "Create a video", style: "openai" },
  { method: "GET", path: "/api/v1/videos/{id}", summary: "Retrieve a video", style: "openai" },
  { method: "DELETE", path: "/api/v1/videos/{id}", summary: "Delete a video", style: "openai" },
  { method: "GET", path: "/api/v1/videos/{id}/content", summary: "Download video content", style: "openai" },
  { method: "POST", path: "/api/v1/videos/{id}/remix", summary: "Remix a video", style: "openai" },
  { method: "GET", path: "/api/v1/responses", summary: "List responses", style: "openai" },
  {
    method: "POST",
    path: "/api/v1/responses",
    summary: "Create a response (hosted file_search and assigned MCP tools run on the hub)",
    style: "openai",
    headers: SESSION_AFFINITY_HEADERS,
  },
  { method: "GET", path: "/api/v1/responses/{id}", summary: "Retrieve a response", style: "openai" },
  { method: "DELETE", path: "/api/v1/responses/{id}", summary: "Delete a response", style: "openai" },
  { method: "GET", path: "/api/v1/responses/{id}/input_items", summary: "List a response's input items", style: "openai" },
  { method: "POST", path: "/api/v1/responses/input_tokens", summary: "Count Responses input tokens", style: "openai" },
  {
    method: "POST",
    path: "/api/v1/messages",
    summary: "Create an Anthropic Messages response",
    style: "anthropic",
    headers: SESSION_AFFINITY_HEADERS,
  },
  { method: "POST", path: "/api/v1/messages/count_tokens", summary: "Count Anthropic Messages input tokens", style: "anthropic" },
  {
    method: "POST",
    path: "/api/v1/systemone",
    summary: "Answer System One questions with Jev or another decision model",
    style: "openai",
    headers: SYSTEM_ONE_OPT_INS.map((name) => ({ name, direction: "request" })),
  },
  { method: "POST", path: "/api/v1/integrations/mcp", summary: "Call a published integration tool over MCP", style: "openai" },
  {
    method: "POST",
    path: "/api/v1/mcp",
    summary: "Answer MCP clients of the removed combined endpoint with a JSON-RPC error that points to /api/v1/mcp/{serverId}",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcp",
    summary:
      "List the caller's MCP endpoints: one per MCP server, one per readable knowledge base, all knowledge bases, and the LLM Hub system endpoint when allowed",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcp/{serverId}",
    summary: "List and call the tools of one MCP server under their own names, and read its resources and prompts",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcp/{serverId}",
    summary: "Open the MCP notification stream (Streamable HTTP 2025-03-26 to 2025-11-25) or the deprecated HTTP+SSE stream for one MCP server",
    style: "openai",
  },
  {
    method: "DELETE",
    path: "/api/v1/mcp/{serverId}",
    summary: "End an MCP Streamable HTTP session (2025-03-26 to 2025-11-25) of one MCP server",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcp/{serverId}/sse",
    summary: "Open the deprecated MCP HTTP+SSE stream for one MCP server (2024-11-05 transport)",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcp/{serverId}/messages",
    summary: "Send a message on an open MCP HTTP+SSE stream of one MCP server",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcp/{serverId}/{instance}",
    summary: "List and call the tools of one instance of an MCP server, without the instance argument",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcp/{serverId}/{instance}",
    summary:
      "Open the MCP notification stream (Streamable HTTP 2025-03-26 to 2025-11-25) or the deprecated HTTP+SSE stream for one instance of an MCP server",
    style: "openai",
  },
  {
    method: "DELETE",
    path: "/api/v1/mcp/{serverId}/{instance}",
    summary: "End an MCP Streamable HTTP session (2025-03-26 to 2025-11-25) of one instance of an MCP server",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcp/{serverId}/{instance}/sse",
    summary: "Open the deprecated MCP HTTP+SSE stream for one instance of an MCP server (2024-11-05 transport)",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcp/{serverId}/{instance}/messages",
    summary: "Send a message on an open MCP HTTP+SSE stream of one instance of an MCP server",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcpkb",
    summary: "Search and read every knowledge base the caller may read over MCP, as tools, resources, and prompts",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcpkb",
    summary:
      "Open the MCP notification stream (Streamable HTTP 2025-03-26 to 2025-11-25) or the deprecated HTTP+SSE stream for all knowledge bases",
    style: "openai",
  },
  {
    method: "DELETE",
    path: "/api/v1/mcpkb",
    summary: "End an MCP Streamable HTTP session (2025-03-26 to 2025-11-25) of all knowledge bases",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcpkb/sse",
    summary: "Open the deprecated MCP HTTP+SSE stream for all knowledge bases (2024-11-05 transport)",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcpkb/messages",
    summary: "Send a message on an open MCP HTTP+SSE stream of all knowledge bases",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcpkb/{storeId}",
    summary: "Search and read one knowledge base over MCP, as tools, resources, and prompts",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcpkb/{storeId}",
    summary:
      "Open the MCP notification stream (Streamable HTTP 2025-03-26 to 2025-11-25) or the deprecated HTTP+SSE stream for one knowledge base",
    style: "openai",
  },
  {
    method: "DELETE",
    path: "/api/v1/mcpkb/{storeId}",
    summary: "End an MCP Streamable HTTP session (2025-03-26 to 2025-11-25) of one knowledge base",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcpkb/{storeId}/sse",
    summary: "Open the deprecated MCP HTTP+SSE stream for one knowledge base (2024-11-05 transport)",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcpkb/{storeId}/messages",
    summary: "Send a message on an open MCP HTTP+SSE stream of one knowledge base",
    style: "openai",
  },
  { method: "POST", path: "/api/v1/mcpsys", summary: "Use LLM Hub itself over MCP within the token's system permissions", style: "openai" },
  { method: "GET", path: "/api/v1/mcpsys", summary: "Open the deprecated MCP HTTP+SSE stream for the LLM Hub system tools", style: "openai" },
  {
    method: "DELETE",
    path: "/api/v1/mcpsys",
    summary: "End an MCP Streamable HTTP session (2025-03-26 to 2025-11-25) of the LLM Hub system tools",
    style: "openai",
  },
  {
    method: "GET",
    path: "/api/v1/mcpsys/sse",
    summary: "Open the deprecated MCP HTTP+SSE stream for the LLM Hub system tools (2024-11-05 transport)",
    style: "openai",
  },
  {
    method: "POST",
    path: "/api/v1/mcpsys/messages",
    summary: "Send a message on an open MCP HTTP+SSE stream of the LLM Hub system tools",
    style: "openai",
  },
  { method: "POST", path: "/api/v1/moderations", summary: "Classify content", style: "openai" },
  { method: "POST", path: "/api/v1/ocr", summary: "Extract text from images", style: "openai" },
  { method: "POST", path: "/api/subscription/v1/chat/completions", summary: "Create a chat completion on a subscription", style: "openai" },
  { method: "POST", path: "/api/subscription/v1/responses", summary: "Create a response on a subscription", style: "openai" },
  {
    method: "POST",
    path: "/api/subscription/v1/messages",
    summary: "Create an Anthropic Messages response on a subscription",
    style: "anthropic",
  },
  {
    method: "POST",
    path: "/api/subscription/v1/messages/count_tokens",
    summary: "Count Anthropic Messages input tokens on a subscription",
    style: "anthropic",
  },
  { method: "GET", path: "/api/subscription/v1/models", summary: "List models served by subscriptions", style: "dual" },
  { method: "GET", path: "/api/subscription/v1/models/{id}", summary: "Retrieve a model served by subscriptions", style: "dual" },
  { method: "GET", path: "/api/mgmt/me", summary: "Show the key's user and effective permissions", style: "management" },
  { method: "GET", path: "/api/mgmt/keys", summary: "List API keys", style: "management" },
  { method: "POST", path: "/api/mgmt/keys", summary: "Create an API key", style: "management" },
  { method: "GET", path: "/api/mgmt/keys/{id}", summary: "Retrieve an API key", style: "management" },
  { method: "PATCH", path: "/api/mgmt/keys/{id}", summary: "Update an API key", style: "management" },
  { method: "DELETE", path: "/api/mgmt/keys/{id}", summary: "Delete an API key", style: "management" },
  { method: "POST", path: "/api/mgmt/keys/{id}/rotate", summary: "Rotate an API key secret", style: "management" },
  { method: "POST", path: "/api/mgmt/keys/{id}/pause", summary: "Pause an API key", style: "management" },
  { method: "POST", path: "/api/mgmt/keys/{id}/resume", summary: "Resume a paused API key", style: "management" },
  { method: "GET", path: "/api/mgmt/models", summary: "List model aliases", style: "management" },
  { method: "POST", path: "/api/mgmt/models", summary: "Create a model alias", style: "management" },
  { method: "GET", path: "/api/mgmt/models/{alias}", summary: "Retrieve a model alias", style: "management" },
  { method: "PATCH", path: "/api/mgmt/models/{alias}", summary: "Update a model alias", style: "management" },
  { method: "DELETE", path: "/api/mgmt/models/{alias}", summary: "Delete a model alias", style: "management" },
  { method: "GET", path: "/api/mgmt/providers", summary: "List providers", style: "management" },
  { method: "POST", path: "/api/mgmt/providers", summary: "Connect a provider", style: "management" },
  { method: "GET", path: "/api/mgmt/providers/{id}", summary: "Retrieve a provider", style: "management" },
  { method: "PATCH", path: "/api/mgmt/providers/{id}", summary: "Update a provider", style: "management" },
  { method: "DELETE", path: "/api/mgmt/providers/{id}", summary: "Delete a provider", style: "management" },
  { method: "POST", path: "/api/mgmt/providers/{id}/discover", summary: "Refresh a provider's model list", style: "management" },
  { method: "POST", path: "/api/mgmt/providers/{id}/import", summary: "Import provider models as aliases", style: "management" },
  { method: "GET", path: "/api/mgmt/organizations", summary: "List companies", style: "management" },
  { method: "POST", path: "/api/mgmt/organizations", summary: "Create a company", style: "management" },
  { method: "GET", path: "/api/mgmt/organizations/{id}", summary: "Retrieve a company", style: "management" },
  { method: "PATCH", path: "/api/mgmt/organizations/{id}", summary: "Rename a company", style: "management" },
  { method: "DELETE", path: "/api/mgmt/organizations/{id}", summary: "Delete a company", style: "management" },
  { method: "POST", path: "/api/mgmt/organizations/{id}/pause", summary: "Pause every API key of a company", style: "management" },
  { method: "POST", path: "/api/mgmt/organizations/{id}/resume", summary: "Resume a paused company", style: "management" },
  { method: "GET", path: "/api/mgmt/teams", summary: "List departments", style: "management" },
  { method: "POST", path: "/api/mgmt/teams", summary: "Create a department", style: "management" },
  { method: "GET", path: "/api/mgmt/teams/{id}", summary: "Retrieve a department", style: "management" },
  { method: "PATCH", path: "/api/mgmt/teams/{id}", summary: "Update a department", style: "management" },
  { method: "DELETE", path: "/api/mgmt/teams/{id}", summary: "Delete a department", style: "management" },
  { method: "POST", path: "/api/mgmt/teams/{id}/pause", summary: "Pause every API key of a department", style: "management" },
  { method: "POST", path: "/api/mgmt/teams/{id}/resume", summary: "Resume a paused department", style: "management" },
  { method: "GET", path: "/api/mgmt/members", summary: "List people of companies", style: "management" },
  { method: "POST", path: "/api/mgmt/members", summary: "Add a person to a company", style: "management" },
  { method: "GET", path: "/api/mgmt/members/{id}", summary: "Retrieve a person", style: "management" },
  { method: "PATCH", path: "/api/mgmt/members/{id}", summary: "Update a person", style: "management" },
  { method: "DELETE", path: "/api/mgmt/members/{id}", summary: "Delete a person and revoke their keys", style: "management" },
  { method: "POST", path: "/api/mgmt/members/{id}/pause", summary: "Pause every personal key of a person", style: "management" },
  { method: "POST", path: "/api/mgmt/members/{id}/resume", summary: "Resume a paused person", style: "management" },
  { method: "GET", path: "/api/mgmt/projects", summary: "List projects", style: "management" },
  { method: "POST", path: "/api/mgmt/projects", summary: "Create a project", style: "management" },
  { method: "GET", path: "/api/mgmt/projects/{id}", summary: "Retrieve a project", style: "management" },
  { method: "PATCH", path: "/api/mgmt/projects/{id}", summary: "Update a project", style: "management" },
  { method: "DELETE", path: "/api/mgmt/projects/{id}", summary: "Delete a project and revoke its keys", style: "management" },
  { method: "POST", path: "/api/mgmt/projects/{id}/pause", summary: "Pause every API key of a project", style: "management" },
  { method: "POST", path: "/api/mgmt/projects/{id}/resume", summary: "Resume a paused project", style: "management" },
  { method: "GET", path: "/api/mgmt/budgets", summary: "List budgets", style: "management" },
  { method: "PUT", path: "/api/mgmt/budgets/alerts", summary: "Set budget alert thresholds", style: "management" },
  { method: "PUT", path: "/api/mgmt/budgets/{entity_type}/{entity_id}", summary: "Set a budget", style: "management" },
  { method: "POST", path: "/api/mgmt/budgets/{entity_type}/{entity_id}/temporary", summary: "Add a temporary budget", style: "management" },
  { method: "GET", path: "/api/mgmt/markups", summary: "List markups and discounts", style: "management" },
  { method: "POST", path: "/api/mgmt/markups", summary: "Create a markup or discount", style: "management" },
  { method: "GET", path: "/api/mgmt/markups/{id}", summary: "Retrieve a markup", style: "management" },
  { method: "PATCH", path: "/api/mgmt/markups/{id}", summary: "Update a markup", style: "management" },
  { method: "DELETE", path: "/api/mgmt/markups/{id}", summary: "Delete a markup", style: "management" },
  { method: "GET", path: "/api/mgmt/usage", summary: "Summarize usage and spend", style: "management" },
  { method: "GET", path: "/api/mgmt/logs/requests", summary: "List request logs", style: "management" },
  { method: "GET", path: "/api/mgmt/logs/sessions", summary: "List agent sessions with totals", style: "management" },
  { method: "GET", path: "/api/mgmt/logs/spend", summary: "List spend events", style: "management" },
  { method: "GET", path: "/api/mgmt/logs/audit", summary: "List audit events", style: "management" },
];

export const APP_API_PATHS: OpenApiPath[] = APP_API_CATALOG.map((entry) => ({
  method: entry.method,
  path: `${APP_API_PREFIX}${entry.path}`,
  summary: entry.summary,
  style: "app",
}));

export const OPENAPI_PATHS: OpenApiPath[] = [...GATEWAY_PATHS, ...APP_API_PATHS];
