import "server-only";
import { env } from "@/lib/env";
import { clientClosedError, GateError } from "@/lib/gateway/errors";
import {
  anthropicToChat,
  chatToAnthropic,
  claude47OrLater,
  withCacheBreakpoints,
  withinCacheBreakpointLimit,
} from "@/lib/gateway/protocols/anthropic";
import { withAnthropicModelParams } from "@/lib/gateway/protocols/anthropic-model-params";
import { SYSTEM_ONE_OPT_INS } from "@/lib/gateway/protocols/systemone-headers";
import { withSingleLeadingSystem } from "@/lib/gateway/protocols/leading-system";
import { ANTHROPIC_VERSION_2023, ANTHROPIC_VERSION_HEADER, anthropicVersionOf } from "@/lib/gateway/protocols/anthropic-version";
import { plainModel } from "@/lib/gateway/catalog/model-alias";
import { accessOf } from "@/lib/gateway/routing/account-access";
import { noteServed, runAffinity } from "@/lib/gateway/routing/deployment-affinity";
import { SESSION_AFFINITY_HEADER } from "@/lib/gateway/routing/session-fingerprint";
import { cleanModelName, effectivePool, hiddenFrom, outsidePool, routable } from "@/lib/gateway/routing/route-pool";
import { servesMessages, speaksAnthropic, speaksGoogle, speaksKimi, speaksMuse } from "@/lib/gateway/upstreams/provider-kinds";
import {
  carriesAutoModeChecks,
  entitlementRefusal,
  withClaudeBetas,
  withClaudeIdentity,
  withoutAutoModeBetas,
} from "@/lib/gateway/upstreams/claude";
import {
  ANTIGRAVITY_STREAM_PATH,
  antigravityCompletion,
  chatToAntigravity,
  googleRetryAt,
  withProject,
} from "@/lib/gateway/upstreams/antigravity";
import { instructionsRefused } from "@/lib/gateway/upstreams/antigravity-instructions";
import { chatToCodex, codexCompletion } from "@/lib/gateway/upstreams/codex";
import {
  googlePath,
  googlePayload,
  googleResponse,
  googleWire,
  keepsThinkingBlocks,
  requireVertexEmbeddingPredictions,
  vertexEmbeddingChunks,
} from "@/lib/gateway/upstreams/google";
import { forgetVertexToken } from "@/lib/gateway/upstreams/vertex-credentials";
import { deploymentAuth } from "@/lib/gateway/upstreams/credentials";
import { connectHeaders, connectUrl, viaConnect } from "@/lib/gateway/upstreams/connect";
import { DEVIN_CHAT_PATH, windowReset } from "@/lib/gateway/upstreams/devin-account";
import { chatToDevin, devinCompletion, encodeDevinRequest } from "@/lib/gateway/upstreams/devin";
import { kimiChatBody } from "@/lib/gateway/upstreams/kimi";
import { promptCacheHeaders, withOpenRouterClaudeCache } from "@/lib/gateway/upstreams/prompt-cache";
import { observeClaudeLimits, observeCodexLimits, observeLimitWindows, recordStreamTraffic } from "@/lib/gateway/upstreams/limit-store";
import { chatToMuse, museCompletion } from "@/lib/gateway/upstreams/muse";
import {
  openRouterFormBody,
  openRouterMediaBody,
  openRouterPath,
  openRouterTakesJson,
  speaksOpenRouter,
} from "@/lib/gateway/upstreams/openrouter-media";
import { limitsSnapshot } from "@/lib/gateway/upstreams/subscription-limits";
import { claudeRejectionReset } from "@/lib/gateway/upstreams/observed-limits";
import { retryAfterMs } from "@/lib/gateway/upstreams/reset-credits";
import {
  acquireGroup,
  defaultBase,
  loadGroup,
  markFailure,
  markRejected,
  markSuccess,
  markThrottled,
  openaiRoot,
} from "@/lib/gateway/routing/runtime";
import { isConcurrencyLimited } from "@/lib/gateway/routing/concurrency";
import { applyProviderServiceMode, requestRoutingOverride, serviceModeHeaders, withHubServiceMode } from "@/lib/gateway/dispatch/service-mode";
import { asRecord, asString, isUnavailableError, RouterError, routerGateError } from "@/lib/gateway/core";
import { parseJsonOrNull } from "@/lib/utils/json";
import { costFilter, costRejected } from "@/lib/gateway/billing/cost-cap";
import { SAFEGUARDS_FIELD } from "@/lib/gateway/safety/pii";
import type { DevinResetLookup } from "@/types/devin";
import type { AnthropicErrorDetails, GateErrorOptions } from "@/types/errors";
import type { JsonMap, Principal, ProxyFirstResult } from "@/types/gateway";
import type { ResolvedDeployment, RoutePool, RouterWait, RunRouting } from "@/types/routing";
import type { LimitWindow, UpstreamAuth } from "@/types/providers";

const BEDROCK_MODEL = /(?:^|\.)anthropic\.claude-/i;
const BEDROCK_HOST = /(?:^|[.-])bedrock(?:[.-]|$)/i;
const UNFORWARDED_CLIENT_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "authorization",
  ANTHROPIC_VERSION_HEADER,
  SESSION_AFFINITY_HEADER,
]);

function onBedrock(dep: ResolvedDeployment): boolean {
  if (BEDROCK_MODEL.test(dep.model)) return true;
  return URL.canParse(dep.base_url) && BEDROCK_HOST.test(new URL(dep.base_url).hostname);
}

export function upstreamAnthropicVersion(dep: ResolvedDeployment, clientHeaders?: HeadersInit): string | null {
  const requested = anthropicVersionOf(clientHeaders);
  if (speaksAnthropic(dep.kind)) {
    if (!requested || (onBedrock(dep) && !claude47OrLater(dep.model))) return ANTHROPIC_VERSION_2023;
    return requested;
  }
  return servesMessages(dep.kind) && requested ? ANTHROPIC_VERSION_2023 : null;
}

function autoModeClientHeaders(kind: string, extra?: HeadersInit): HeadersInit | undefined {
  if (!extra || carriesAutoModeChecks(kind)) return extra;
  const headers = new Headers(extra);
  const betas = headers.get("anthropic-beta");
  if (betas === null) return extra;
  const kept = withoutAutoModeBetas(betas);
  if (kept === betas) return extra;
  if (kept) headers.set("anthropic-beta", kept);
  else headers.delete("anthropic-beta");
  return headers;
}

export function upstreamHeaders(dep: ResolvedDeployment, auth: UpstreamAuth, extra?: HeadersInit, path = ""): Record<string, string> {
  const client = autoModeClientHeaders(dep.kind, extra);
  if (viaConnect(dep)) return connectHeaders(auth, client);
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (dep.kind === "anthropic") {
    headers["x-api-key"] = auth.key;
  } else if (auth.keyHeader) {
    if (auth.key) headers[auth.keyHeader] = auth.key;
  } else if (auth.key) {
    headers.Authorization = `Bearer ${auth.key}`;
  }
  if (speaksOpenRouter(dep.kind)) {
    headers["HTTP-Referer"] = env.NEXT_PUBLIC_APP_URL;
    headers["X-Title"] = "LLM Hub";
  }
  const forwardAll = speaksAnthropic(dep.kind);
  if (client) {
    const src = client instanceof Headers ? client : new Headers(client);
    src.forEach((value, key) => {
      const name = key.toLowerCase();
      if (UNFORWARDED_CLIENT_HEADERS.has(name)) return;
      if (path === "/systemone") {
        if (value !== "true" || !SYSTEM_ONE_OPT_INS.includes(name)) return;
      } else if (!forwardAll && name !== "anthropic-beta") return;
      headers[key] = value;
    });
  }
  const merged = dep.kind === "claude" ? withClaudeBetas(headers) : headers;
  const clientHeaderNames = new Set(Object.keys(merged).map((name) => name.toLowerCase()));
  for (const [key, value] of Object.entries(auth.headers)) {
    if (dep.kind === "claude" && clientHeaderNames.has(key.toLowerCase())) continue;
    for (const name of Object.keys(merged)) {
      if (name.toLowerCase() === key.toLowerCase()) delete merged[name];
    }
    merged[key] = value;
  }
  for (const name of Object.keys(merged)) {
    if (name.toLowerCase() === ANTHROPIC_VERSION_HEADER) delete merged[name];
  }
  const version = upstreamAnthropicVersion(dep, extra);
  if (version) merged[ANTHROPIC_VERSION_HEADER] = version;
  return merged;
}

export function requestHeaders(
  dep: ResolvedDeployment,
  auth: UpstreamAuth,
  body: JsonMap,
  groupStrategy = "",
  extra?: HeadersInit,
): Record<string, string> {
  const own = upstreamHeaders(dep, auth, extra);
  if (viaConnect(dep)) return own;
  return mergeUpstreamHeaders(own, serviceModeHeaders(dep.kind, body, groupStrategy, dep.model, dep.facts), promptCacheHeaders(dep.kind, body));
}

export function mergeUpstreamHeaders(...sets: Record<string, string>[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const set of sets) {
    for (const [key, value] of Object.entries(set)) {
      const existing = out[key];
      if (key.toLowerCase() === "anthropic-beta" && existing) {
        const values = new Set(
          `${existing},${value}`
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
        );
        out[key] = [...values].join(",");
      } else {
        out[key] = value;
      }
    }
  }
  return out;
}

export function observeUpstreamLimits(dep: ResolvedDeployment, headers: Headers): void {
  const provider = dep.provider;
  if (!provider) return;
  recordStreamTraffic(provider.id);
  if (provider.connect) return;
  if (provider.kind === "claude") void observeClaudeLimits(provider.id, headers);
  else if (provider.kind === "codex") void observeCodexLimits(provider.id, headers);
}

export function observeUpstreamStatus(dep: ResolvedDeployment, status: number): void {
  if (status === 401 && dep.provider?.kind === "vertex") forgetVertexToken(dep.provider.id);
}

export function upstreamModel(dep: ResolvedDeployment, body: JsonMap | null | undefined): string {
  return dep.model || plainModel(asString(body?.model));
}

export function wireBody(dep: ResolvedDeployment, auth: UpstreamAuth, path: string, payload: JsonMap): JsonMap {
  if (viaConnect(dep)) return payload;
  if (speaksGoogle(dep.kind)) return googleWire(dep.kind, path, payload, dep.model || asString(payload.model));
  return withProject(dep, auth, payload);
}

export function museUsageObserver(dep: ResolvedDeployment): ((windows: LimitWindow[]) => void) | undefined {
  const provider = dep.provider;
  if (provider?.kind !== "muse_code" || provider.connect) return undefined;
  return (windows) => {
    recordStreamTraffic(provider.id);
    void observeLimitWindows(provider.id, windows);
  };
}

function nativeChatPath(path: string): boolean {
  return path.includes("chat/completions");
}

export function devinResetLookup(dep: ResolvedDeployment): DevinResetLookup {
  const providerId = dep.provider?.id ?? "";
  return (windowSeconds) => (providerId ? windowReset(limitsSnapshot(providerId), windowSeconds) : null);
}

export function wireKind(dep: ResolvedDeployment): string {
  return viaConnect(dep) ? "connect" : dep.kind;
}

export function redirectPolicy(dep: ResolvedDeployment): Pick<RequestInit, "redirect"> {
  return viaConnect(dep) ? { redirect: "error" } : {};
}

export function upstreamBody(dep: ResolvedDeployment, auth: UpstreamAuth, path: string, payload: JsonMap): BodyInit {
  if (wireKind(dep) === "devin") return encodeDevinRequest(payload, auth.key);
  return JSON.stringify(wireBody(dep, auth, path, payload));
}

export function streamAccept(dep: ResolvedDeployment): string {
  return wireKind(dep) === "devin" ? "*/*" : "text/event-stream";
}

const XAI_EFFORT_MIN_VERSION = 4.5;
const XAI_XHIGH_MIN_VERSION = 4.6;
const GATEWAY_ONLY_KEYS = ["fallbacks", "fallback", "tags", "tag"] as const;

function withoutThinkingBlocks(messages: unknown): unknown {
  if (!Array.isArray(messages)) return messages;
  return messages.map((raw) => {
    const message = asRecord(raw);
    if (!message || !("thinking_blocks" in message)) return raw;
    const copy = { ...message };
    delete copy.thinking_blocks;
    return copy;
  });
}

export function joinPath(dep: ResolvedDeployment, rel: string, model = dep.model): string {
  if (viaConnect(dep)) return connectUrl(dep, rel);
  const asked = rel.startsWith("/") ? rel : `/${rel}`;
  const path = speaksOpenRouter(dep.kind) ? openRouterPath(asked) : asked;
  if (dep.kind === "codex") return `${defaultBase(dep)}${nativeChatPath(path) ? "/responses" : path}`;
  if (speaksMuse(dep.kind) && nativeChatPath(path)) return `${openaiRoot(defaultBase(dep))}/responses`;
  if (dep.kind === "antigravity") {
    if (!nativeChatPath(path)) throw new GateError(400, "unsupported_endpoint", "this endpoint is not available on antigravity accounts");
    return `${defaultBase(dep)}${ANTIGRAVITY_STREAM_PATH}`;
  }
  if (speaksGoogle(dep.kind)) return googlePath(dep.kind, defaultBase(dep), model, path);
  if (dep.kind === "devin") {
    if (!nativeChatPath(path)) throw new GateError(400, "unsupported_endpoint", "this endpoint is not available on devin accounts");
    return `${defaultBase(dep)}${DEVIN_CHAT_PATH}`;
  }
  const root = openaiRoot(defaultBase(dep));
  if (speaksAnthropic(dep.kind)) {
    if (path === "/chat/completions" || path === "/v1/chat/completions") {
      return `${root.replace(/\/v1$/, "")}/v1/messages`;
    }
    if (path.startsWith("/v1/")) return `${root.replace(/\/v1$/, "")}${path}`;
    return `${root.replace(/\/v1$/, "")}/v1${path}`;
  }
  if (path.startsWith("/v1/")) {
    return `${root.replace(/\/v1$/, "")}${path}`;
  }
  return `${root}${path}`;
}

export function xaiReasoningEffort(model: string, effort: unknown): string | undefined {
  if (typeof effort !== "string") return undefined;
  const match = /grok-(\d+)(?:[.-](\d)(?![0-9]))?/i.exec(model);
  const version = match ? Number(match[1]) + Number(match[2] ?? 0) / 10 : 0;
  if (version < XAI_EFFORT_MIN_VERSION) return effort;
  const xhigh = version >= XAI_XHIGH_MIN_VERSION;
  if (effort === "none" || effort === "minimal") return "low";
  if (effort === "max" || effort === "xhigh") return xhigh ? "xhigh" : "high";
  return effort;
}

export function prepareBody(dep: ResolvedDeployment, path: string, body: JsonMap, groupStrategy = "", clientHeaders?: HeadersInit): JsonMap {
  let payload: JsonMap = { ...body, model: dep.model || (typeof body.model === "string" ? plainModel(body.model) : body.model) };
  for (const key of GATEWAY_ONLY_KEYS) delete payload[key];
  if (!carriesAutoModeChecks(dep.kind)) delete payload[SAFEGUARDS_FIELD];
  if (path === "/systemone") {
    delete payload.stream;
    return payload;
  }
  if (viaConnect(dep)) return withHubServiceMode(payload, groupStrategy);
  if (dep.kind !== "codex" && !speaksMuse(dep.kind)) delete payload.web_search;
  payload = applyProviderServiceMode(dep.kind, payload, groupStrategy, asString(payload.model), dep.facts).body;
  if ((dep.kind === "xai" || dep.kind === "grok_build") && payload.reasoning_effort !== undefined) {
    payload.reasoning_effort = xaiReasoningEffort(String(payload.model ?? ""), payload.reasoning_effort);
  }
  if (
    !speaksAnthropic(dep.kind) &&
    dep.kind !== "codex" &&
    dep.kind !== "devin" &&
    !speaksMuse(dep.kind) &&
    !keepsThinkingBlocks(dep.kind, asString(payload.model)) &&
    Array.isArray(payload.messages)
  ) {
    payload.messages = withoutThinkingBlocks(payload.messages);
  }
  if (dep.merge_system_messages && !speaksAnthropic(dep.kind) && nativeChatPath(path)) payload = withSingleLeadingSystem(payload);
  if (speaksAnthropic(dep.kind)) {
    let native = withinCacheBreakpointLimit(payload);
    if (nativeChatPath(path)) {
      native = chatToAnthropic(payload);
      if (typeof payload.speed === "string") native.speed = payload.speed;
      if (typeof payload.service_tier === "string") native.service_tier = payload.service_tier;
      native = withCacheBreakpoints(native);
    }
    native = withAnthropicModelParams(asString(native.model), native, upstreamAnthropicVersion(dep, clientHeaders));
    return dep.kind === "claude" ? withClaudeIdentity(native) : native;
  }
  if (dep.kind === "codex" && nativeChatPath(path)) return chatToCodex(payload);
  if (dep.kind === "antigravity" && nativeChatPath(path)) {
    return chatToAntigravity(payload, { generation: dep.facts?.generation, relocatesInstructions: instructionsRefused });
  }
  if (speaksMuse(dep.kind) && nativeChatPath(path)) return chatToMuse(payload);
  if (speaksKimi(dep.kind) && nativeChatPath(path)) return kimiChatBody(payload, dep.kind);
  if (speaksGoogle(dep.kind)) return googlePayload(dep.kind, path, payload);
  if (dep.kind === "devin" && nativeChatPath(path)) return chatToDevin(payload, dep.facts);
  if (speaksOpenRouter(dep.kind)) payload = openRouterMediaBody(path, payload, dep.facts?.media?.formats);
  return nativeChatPath(path) ? withOpenRouterClaudeCache(dep.kind, payload) : payload;
}

function decodeBody(dep: ResolvedDeployment, path: string, json: unknown, raw: Uint8Array, model: string, encodingFormat = ""): unknown {
  if (viaConnect(dep)) return json;
  if (speaksAnthropic(dep.kind) && nativeChatPath(path)) {
    const rec = asRecord(json);
    if (rec && rec.type === "message") return anthropicToChat(rec, model);
  }
  if (dep.kind === "codex" && nativeChatPath(path)) {
    return codexCompletion(new TextDecoder().decode(raw), model);
  }
  if (dep.kind === "antigravity" && nativeChatPath(path)) {
    return antigravityCompletion(new TextDecoder().decode(raw), model);
  }
  if (speaksMuse(dep.kind) && nativeChatPath(path)) {
    return museCompletion(new TextDecoder().decode(raw), model, museUsageObserver(dep));
  }
  if (speaksGoogle(dep.kind)) return googleResponse(dep.kind, path, model, new TextDecoder().decode(raw), json, encodingFormat);
  if (dep.kind === "devin" && nativeChatPath(path)) return devinCompletion(raw, model, devinResetLookup(dep));
  return json;
}

type UpstreamReply = { status: number; json: unknown; headers: Headers; raw: Uint8Array };

function parsedJson(text: string): unknown {
  const parsed = parseJsonOrNull(text);
  if (parsed !== null) return parsed;
  return text.trim() === "null" ? null : {};
}

function upstreamJson(raw: Uint8Array, ok: boolean, contentType: string): unknown {
  const text = new TextDecoder().decode(raw);
  if (contentType.includes("json")) return parsedJson(text);
  if (!ok) return parseJsonOrNull(text) ?? {};
  return {};
}

async function readUpstream(dep: ResolvedDeployment, res: Response): Promise<UpstreamReply> {
  observeUpstreamLimits(dep, res.headers);
  observeUpstreamStatus(dep, res.status);
  const raw = new Uint8Array(await res.arrayBuffer());
  return { status: res.status, json: upstreamJson(raw, res.ok, res.headers.get("content-type") ?? ""), headers: res.headers, raw };
}

function decodeUpstream(
  dep: ResolvedDeployment,
  path: string,
  body: JsonMap | null | undefined,
  parsed: UpstreamReply,
  model: string,
): UpstreamReply {
  if (parsed.status < 200 || parsed.status >= 300) return parsed;
  return { ...parsed, json: decodeBody(dep, path, parsed.json, parsed.raw, model, asString(body?.encoding_format)) };
}

function upstreamSignal(timeoutMs: number | undefined, caller: AbortSignal | undefined): AbortSignal {
  const timeout = AbortSignal.timeout(timeoutMs && timeoutMs > 0 ? timeoutMs : 120_000);
  return caller ? AbortSignal.any([timeout, caller]) : timeout;
}

function callerAborted(signal: AbortSignal): GateError {
  const reason: unknown = signal.reason;
  return reason instanceof Error && reason.name === "TimeoutError"
    ? new GateError(504, "upstream_timeout", "upstream request timed out", { requestScoped: true })
    : clientClosedError();
}

export async function jsonFormBody(dep: ResolvedDeployment, path: string, form: unknown): Promise<JsonMap | null> {
  if (!(form instanceof FormData) || viaConnect(dep) || !speaksOpenRouter(dep.kind) || !openRouterTakesJson(path)) return null;
  return openRouterFormBody(form);
}

export async function proxyJson(request: {
  dep: ResolvedDeployment;
  auth: UpstreamAuth;
  method?: string;
  path: string;
  body?: JsonMap | null;
  timeoutMs?: number;
  signal?: AbortSignal;
  rawBody?: BodyInit | null;
  encodeBody?: (payload: JsonMap, kind: string) => Promise<BodyInit>;
  contentType?: string;
  groupStrategy?: string;
  headers?: Record<string, string>;
}): Promise<{ status: number; json: unknown; headers: Headers; raw: Uint8Array }> {
  const fields = await jsonFormBody(request.dep, request.path, request.rawBody);
  const input = fields ? { ...request, body: fields, rawBody: null, contentType: undefined } : request;
  const method = input.method ?? "POST";
  const model = upstreamModel(input.dep, input.body);
  const url = joinPath(input.dep, input.path, model);
  const headers =
    input.path === "/systemone"
      ? upstreamHeaders(input.dep, input.auth, input.headers, input.path)
      : requestHeaders(input.dep, input.auth, input.body ?? {}, input.groupStrategy, input.headers);
  if (input.rawBody instanceof FormData) {
    delete headers["Content-Type"];
  } else if (input.contentType) {
    headers["Content-Type"] = input.contentType;
  }
  const signal = upstreamSignal(input.timeoutMs, input.signal);
  const payload =
    input.rawBody == null && input.body && method !== "GET" && method !== "HEAD"
      ? prepareBody(input.dep, input.path, input.body, input.groupStrategy, input.headers)
      : null;
  const chunks = payload ? vertexEmbeddingChunks(input.dep.kind, input.path, model, payload) : null;
  if (chunks) {
    const predictions: unknown[] = [];
    let headersOut: Headers | null = null;
    for (const chunk of chunks) {
      const res = await fetch(url, { method, headers, signal, body: upstreamBody(input.dep, input.auth, input.path, chunk) });
      const parsed = await readUpstream(input.dep, res);
      if (!res.ok) return parsed;
      const batch = requireVertexEmbeddingPredictions(input.dep.kind, input.path, chunk, parsed.json);
      if (!batch) throw new GateError(502, "upstream_error", "Vertex AI returned no embeddings");
      predictions.push(...batch);
      headersOut = parsed.headers;
    }
    const merged = { predictions };
    const raw = new TextEncoder().encode(JSON.stringify(merged));
    return decodeUpstream(input.dep, input.path, input.body, { status: 200, json: merged, headers: headersOut ?? new Headers(), raw }, model);
  }
  const init: RequestInit = { method, headers, signal, ...redirectPolicy(input.dep) };
  if (input.rawBody != null) init.body = input.rawBody;
  else if (payload && input.encodeBody) {
    init.body = await input.encodeBody(payload, input.dep.kind);
    if (init.body instanceof FormData) delete headers["Content-Type"];
  } else if (payload) init.body = upstreamBody(input.dep, input.auth, input.path, payload);
  const parsed = await readUpstream(input.dep, await fetch(url, init));
  if (payload && parsed.status >= 200 && parsed.status < 300)
    requireVertexEmbeddingPredictions(input.dep.kind, input.path, payload, parsed.json);
  return decodeUpstream(input.dep, input.path, input.body, parsed, model);
}

async function proxyRaw(input: {
  dep: ResolvedDeployment;
  auth: UpstreamAuth;
  method?: string;
  path: string;
  body?: JsonMap | null;
  rawBody?: BodyInit | null;
  contentType?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  groupStrategy?: string;
  headers?: Record<string, string>;
}): Promise<{ status: number; raw: Uint8Array; contentType: string; headers: Headers }> {
  const method = input.method ?? "POST";
  const model = upstreamModel(input.dep, input.body);
  const url = joinPath(input.dep, input.path, model);
  const headers = requestHeaders(input.dep, input.auth, input.body ?? {}, input.groupStrategy, input.headers);
  if (input.rawBody instanceof FormData) {
    delete headers["Content-Type"];
  } else if (input.contentType) {
    headers["Content-Type"] = input.contentType;
  }
  const res = await fetch(url, {
    method,
    headers,
    body:
      input.rawBody ??
      (input.body && method !== "GET"
        ? upstreamBody(input.dep, input.auth, input.path, prepareBody(input.dep, input.path, input.body, input.groupStrategy, input.headers))
        : undefined),
    signal: upstreamSignal(input.timeoutMs, input.signal),
    ...redirectPolicy(input.dep),
  });
  observeUpstreamLimits(input.dep, res.headers);
  observeUpstreamStatus(input.dep, res.status);
  const raw = new Uint8Array(await res.arrayBuffer());
  return {
    status: res.status,
    raw,
    contentType: res.headers.get("content-type") ?? "application/octet-stream",
    headers: res.headers,
  };
}

export function retryableStatus(status: number): boolean {
  return status >= 500 || status === 429;
}

export const DEPLETED_COOLDOWN_MS = 30 * 60_000;

const DEPLETED_MESSAGE =
  /credit balance is too low|insufficient (?:credits|balance|funds)|exceeded your current quota|out of credits|billing hard limit/i;

export function providerDepleted(err: unknown): boolean {
  if (!(err instanceof GateError) || err.requestScoped) return false;
  if (err.status === 402 || err.code === "insufficient_quota") return true;
  return (err.status === 400 || err.status === 403) && DEPLETED_MESSAGE.test(err.message);
}

function detailMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  const rec = asRecord(detail);
  if (rec && typeof rec.message === "string") return rec.message;
  if (!Array.isArray(detail)) return "";
  return detail
    .map((item) => {
      const entry = asRecord(item);
      if (!entry || typeof entry.msg !== "string") return "";
      const loc = Array.isArray(entry.loc) ? entry.loc.map(String).join(".") : "";
      return loc ? `${loc}: ${entry.msg}` : entry.msg;
    })
    .filter(Boolean)
    .join("; ");
}

function errorEnvelope(json: unknown): JsonMap | null {
  return asRecord(Array.isArray(json) ? json[0] : json);
}

function sentMessage(json: unknown): string {
  const rec = errorEnvelope(json);
  const error = asRecord(rec?.error);
  return (
    (typeof error?.message === "string" && error.message) ||
    (typeof rec?.error === "string" && rec.error) ||
    detailMessage(rec?.detail) ||
    (typeof rec?.message === "string" && rec.message) ||
    ""
  );
}

function fallbackMessage(status: number): string {
  return `upstream returned ${status}`;
}

export function upstreamErrorMessage(status: number, json: unknown): string {
  return sentMessage(json) || fallbackMessage(status);
}

const upstreamWorded = new WeakSet<GateError>();

function wordedByUpstream(err: GateError, sent: string): GateError {
  if (sent.trim()) upstreamWorded.add(err);
  return err;
}

export function upstreamWords(err: unknown): string | null {
  return err instanceof GateError && upstreamWorded.has(err) ? err.message : null;
}

const RETRY_JITTER_MAX_MS = 5_000;
const MAX_RETRY_AFTER_MS = 24 * 3_600_000;
const RETRY_AFTER_STATUSES = new Set([503, 529]);

function retryAfterWait(headers: Headers, now: number): number | null {
  const precise = Number(headers.get("retry-after-ms"));
  if (Number.isFinite(precise) && precise > 0) return Math.min(precise, MAX_RETRY_AFTER_MS);
  return retryAfterMs(headers.get("retry-after"), now);
}

export function retryAfterAt(headers: Headers | undefined, now = Date.now(), random = Math.random): number | null {
  const wait = headers ? retryAfterWait(headers, now) : null;
  if (wait === null) return null;
  return now + wait + Math.floor(random() * Math.min(RETRY_JITTER_MAX_MS, wait / 5));
}

export function upstreamRetryAt(status: number, json: unknown, now = Date.now(), headers?: Headers, random = Math.random): number | null {
  if (RETRY_AFTER_STATUSES.has(status)) return retryAfterAt(headers, now, random);
  if (status !== 429) return null;
  const windowReset = headers ? claudeRejectionReset(headers, now) : null;
  if (windowReset !== null) return windowReset;
  const error = asRecord(errorEnvelope(json)?.error);
  const resetsAt = Number(error?.resets_at);
  if (Number.isFinite(resetsAt) && resetsAt > 0) return resetsAt * 1000;
  const resetsIn = Number(error?.resets_in_seconds);
  if (Number.isFinite(resetsIn) && resetsIn > 0) return now + resetsIn * 1000;
  return googleRetryAt(error, now) ?? retryAfterAt(headers, now, random);
}

const UPSTREAM_REQUEST_ID_MAX = 200;
const DETAILS_ERROR_CODE = /^[A-Za-z0-9_.:-]{1,128}$/;

function upstreamRequestId(headers: Headers | undefined): string | null {
  const value = headers?.get("request-id")?.trim() ?? "";
  return value && value.length <= UPSTREAM_REQUEST_ID_MAX ? value : null;
}

function upstreamShouldRetry(headers: Headers | undefined): boolean | null {
  const value = headers?.get("x-should-retry")?.trim().toLowerCase();
  if (value === "true") return true;
  return value === "false" ? false : null;
}

export function upstreamReply(headers: Headers | undefined): Pick<GateErrorOptions, "upstreamRequestId" | "upstreamShouldRetry"> {
  return { upstreamRequestId: upstreamRequestId(headers), upstreamShouldRetry: upstreamShouldRetry(headers) };
}

function errorDetails(error: JsonMap | null): AnthropicErrorDetails | null {
  const code = asRecord(error?.details)?.error_code;
  return typeof code === "string" && DETAILS_ERROR_CODE.test(code) ? { error_code: code } : null;
}

export function upstreamError(status: number, json: unknown, headers?: Headers): GateError {
  const error = asRecord(errorEnvelope(json)?.error);
  const keepsCodes = status !== 401 && status !== 403;
  const passCode = keepsCodes && typeof error?.code === "string" && error.code;
  const sent = sentMessage(json);
  const message = sent || fallbackMessage(status);
  const requestScoped = status === 429 && entitlementRefusal(message);
  return wordedByUpstream(
    new GateError(status || 502, "upstream_error", message, {
      param: typeof error?.param === "string" ? error.param : null,
      upstreamCode: passCode || undefined,
      retryAt: requestScoped ? null : upstreamRetryAt(status, json, Date.now(), headers),
      requestScoped,
      details: keepsCodes ? errorDetails(error) : null,
      ...upstreamReply(headers),
    }),
    sent,
  );
}

export function withDeploymentModel(raw: BodyInit | undefined, model: string): BodyInit | undefined {
  if (!(raw instanceof FormData) || !model) return raw;
  const form = new FormData();
  for (const [key, value] of raw.entries()) form.append(key, value);
  form.set("model", model);
  return form;
}

function recoversSooner(wait: RouterWait | null, failure: GateError): boolean {
  return wait !== null && failure.retryAt !== null && wait.retryAt < failure.retryAt;
}

function unavailableFailure(err: unknown, upstreamFailure: GateError | null, limitReason: string | null): GateError {
  const routed = (failure: unknown) =>
    routerGateError(failure) ?? new GateError(503, "no_healthy_deployment", "no healthy deployment for model");
  if (!isUnavailableError(err)) return upstreamFailure ?? routed(err);
  if (err.wait?.limited) return routed(new RouterError(err.message, err.code, err.wait, limitReason));
  if (!upstreamFailure || recoversSooner(err.wait, upstreamFailure)) return routed(err);
  return upstreamFailure;
}

export async function forwardToModel(
  aliases: string[],
  principal: Principal,
  path: string,
  body: JsonMap | null,
  opts?: {
    method?: string;
    rawBody?: BodyInit;
    encodeBody?: (payload: JsonMap, kind: string) => Promise<BodyInit>;
    contentType?: string;
    binary?: boolean;
    headers?: Record<string, string>;
    pool?: RoutePool;
    timeoutMs?: number;
    signal?: AbortSignal;
  },
): Promise<ProxyFirstResult> {
  let last: GateError = new GateError(404, "model_not_found", "no deployment for model", { param: "model" });
  let upstreamFailure: GateError | null = null;
  const cost = costFilter(principal, body, opts?.rawBody instanceof FormData ? opts.rawBody : undefined);
  const access = accessOf(principal);
  const sharedModel = principal.connect?.model;
  const pool = opts?.pool ?? "api";
  const run: RunRouting = { session: "", tried: new Set(), affinity: runAffinity(principal, body, opts?.headers) };
  const filtered = aliases.filter((name) => name && name !== "auto");
  for (const [index, alias] of filtered.entries()) {
    let limitReason: string | null = null;
    let group;
    try {
      group = await loadGroup(alias);
    } catch {
      continue;
    }
    if (hiddenFrom(pool, group.mapped)) continue;
    const activePool = effectivePool(pool, group.mapped, Boolean(group.subscription_direct) && !principal.connect);
    const inPool = routable(activePool);
    if (group.mapped.length && !group.mapped.some(inPool) && !group.overflow_group) {
      const requested =
        index === 0 ? principal.trace?.requestedModel || alias : principal.trace?.requestedFallbacks?.get(cleanModelName(alias)) || alias;
      last = outsidePool(pool, pool, {
        requested,
        alias: group.alias,
        hasApiRoute: !principal.connect && group.mapped.some(routable("api")),
        hasSubscriptionRoute: group.mapped.some(routable("subscription")),
      });
      continue;
    }
    const attempts = Math.max(0, group.num_retries) + 1;
    let depleted = 0;
    for (let attempt = 0; attempt < attempts; attempt++) {
      if (opts?.signal?.aborted) throw callerAborted(opts.signal);
      let acquired;
      try {
        acquired = await acquireGroup(
          group,
          principal.routeLimits[alias],
          (dep) => inPool(dep) && (!sharedModel || dep.model === sharedModel),
          requestRoutingOverride(body),
          cost,
          access,
          run,
        );
      } catch (err) {
        if (costRejected(err)) throw err;
        if (!providerDepleted(last)) {
          last = isConcurrencyLimited(err) ? err : unavailableFailure(err, upstreamFailure, limitReason);
        }
        break;
      }
      const { dep, release } = acquired;
      try {
        let auth: UpstreamAuth;
        try {
          auth = await deploymentAuth(dep);
        } catch (err) {
          last = err instanceof GateError ? err : new GateError(503, "no_provider_key", "no API key for deployment");
          break;
        }
        const started = Date.now();
        const request = {
          dep,
          auth,
          path,
          body,
          rawBody: withDeploymentModel(opts?.rawBody, dep.model),
          encodeBody: opts?.encodeBody,
          contentType: opts?.contentType,
          method: opts?.method,
          groupStrategy: group.strategy,
          headers: opts?.headers,
          timeoutMs: opts?.timeoutMs,
          signal: opts?.signal,
        };
        const proxied = opts?.binary ? { ...(await proxyRaw(request)), json: {} as unknown } : await proxyJson(request);
        if (proxied.status < 400) {
          markSuccess(dep, Date.now() - started);
          if (pool !== "internal") noteServed(principal.trace, dep, acquired.affinity);
          return {
            status: proxied.status,
            json: proxied.json,
            raw: proxied.raw,
            contentType: proxied.headers.get("content-type") ?? (opts?.binary ? "application/octet-stream" : "application/json"),
            depId: dep.id,
            alias,
            dep,
            group,
          };
        }
        run.affinity?.failed.add(dep.id);
        const json = opts?.binary
          ? (() => {
              try {
                return JSON.parse(new TextDecoder().decode(proxied.raw)) as unknown;
              } catch {
                return null;
              }
            })()
          : proxied.json;
        last = upstreamError(proxied.status, json, proxied.headers);
        upstreamFailure = last;
        if (last.status === 429 && !last.requestScoped) limitReason = upstreamWords(last) ?? limitReason;
        if (providerDepleted(last)) {
          markRejected(dep, Date.now() + DEPLETED_COOLDOWN_MS, { reason: "depleted", status: last.status });
          if (depleted < group.mapped.length) {
            depleted++;
            attempt--;
          }
          continue;
        }
        if (!retryableStatus(proxied.status)) throw last;
        if (proxied.status === 429) markThrottled(dep);
        markFailure(dep, last.retryAt, last.status);
      } catch (err) {
        if (opts?.signal?.aborted) throw callerAborted(opts.signal);
        run.affinity?.failed.add(dep.id);
        if (err instanceof GateError && !retryableStatus(err.status)) throw err;
        markFailure(dep, err instanceof GateError ? err.retryAt : null, err instanceof GateError ? err.status : null);
        last = err instanceof GateError ? err : new GateError(502, "upstream_error", "upstream request failed");
        upstreamFailure = last;
      } finally {
        release();
      }
    }
  }
  throw last;
}
