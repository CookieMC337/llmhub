import "server-only";

import db, { type Queryable } from "@/lib/db/prisma";
import { atomic } from "@/lib/db/sql";
import type { RowInput } from "@/lib/db/types";
import { requirePlatformPermission } from "@/lib/auth/guards";
import { hasPerm, PERMISSIONS } from "@/lib/auth/permissions";
import { writeAudit } from "@/lib/audit";
import {
  concurrencyLimit,
  defaultConcurrency,
  isSignInKind,
  PROVIDER_CATALOG,
  reportsLimits,
  signInMethod,
} from "@/lib/gateway/upstreams/provider-kinds";
import { seal } from "@/lib/crypto";
import { KNOWN_KINDS } from "@/lib/gateway/core";
import { catalogTargets } from "@/lib/gateway/catalog/catalog-entries";
import { addRoute, markRouted } from "@/lib/gateway/catalog/catalog-routes";
import { scheduleCatalogTask } from "@/lib/gateway/catalog/catalog-tasks";
import { assignmentTargets } from "@/lib/gateway/routing/account-assignments";
import { reactivateAccount, restartAccount } from "@/lib/gateway/routing/account-reactivation";
import { loginData } from "@/lib/gateway/upstreams/credentials";
import { upstreamBaseUrl } from "@/lib/gateway/upstreams/base-url";
import { forgetVertexToken, vertexConnection, vertexView } from "@/lib/gateway/upstreams/vertex-credentials";
import { baseName, newModelMode, vendorOf } from "@/lib/gateway/catalog/model-catalog";
import { refreshProviderModels } from "@/lib/gateway/upstreams/discovery";
import { matchingConnection, pruneSupersededLogins, sameSignInAccount } from "@/lib/providers/account-match";
import { forgetRemovedGroups, removeModelGroups } from "@/lib/models/groups";
import { providerPresetUsage } from "@/lib/providers/preset-usage";
import { removeProviderConnection } from "@/lib/providers/provider-removal";
import { discoveredOf } from "@/lib/gateway/upstreams/provider-prices";
import { MANUAL_REFRESH_GAP_MS, pollAccounts, readLimitSnapshot, readLimitSnapshots } from "@/lib/gateway/upstreams/limit-store";
import { syncConnectLink, syncDueConnectLinks } from "@/lib/connect/link-sync";
import { refreshConnectAccount } from "@/lib/connect/model-refresh";
import { connectAccountStatus, holdReason, hostLogging } from "@/lib/connect/protocol";
import { currentRefreshCaps } from "@/lib/providers/account-routing";
import { refreshAccountsLimits } from "@/lib/providers/limit-refresh";
import {
  completeAuthorization,
  isCodeGrant,
  openCredential,
  openTicket,
  pollDeviceCode,
  sealCredential,
  sealTicket,
  startAuthorization,
} from "@/lib/gateway/upstreams/subscription-sign-in";
import {
  DEFAULT_NEW_MODEL_MODE,
  NEW_MODEL_MODES,
  providerConcurrencySchema,
  providerPolicySchema,
  USAGE_CEILING_MAX,
  usageCeilingSchema,
  vertexTargetSchema,
} from "@/schemas/providers";
import { providerRemovalSchema } from "@/schemas/models";
import type {
  ImportCandidate,
  LimitRefreshOutcome,
  LimitSnapshot,
  LimitSnapshotList,
  ProviderConcurrency,
  ProviderConcurrencyView,
  ProviderConnectView,
  ProviderPolicyInput,
  ProviderRecord,
  ProvidersPage,
  ProviderSignIn,
  ProviderSyncRecord,
  SignInCredential,
  SignInPollResult,
  SignInStart,
  SubscriptionLimits,
  VertexTarget,
} from "@/types/providers";
import type { NewModelMode } from "@/types/model-catalog";

const SLOW_DOWN_STEP_S = 5;

function specFor(kind: string) {
  return PROVIDER_CATALOG.find((k) => k.kind === kind);
}

function connectOf(row: ProviderRecord): ProviderConnectView | null {
  if (!row.connect) return null;
  const status = row.connect.link.status === "revoked" ? "expired" : connectAccountStatus(row.connect.status);
  const { link } = row.connect;
  const reason = holdReason(link);
  return {
    linkId: row.connect.linkId,
    label: link.label,
    status,
    logging: hostLogging(link.hostLogsContent),
    pii: hostLogging(link.hostInspectsPii),
    held: reason !== "none",
    holdReason: reason,
  };
}

function signInOf(row: ProviderRecord): ProviderSignIn | null {
  const source = row.connect ?? row.login;
  if (!source) return null;
  return {
    account: source.account,
    plan: source.plan,
    status: source.status === "active" ? "active" : "expired",
  };
}

export function publicProvider(row: ProviderRecord) {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    baseUrl: row.baseUrl,
    hasApiKey: Boolean(row.apiKey),
    enabled: row.enabled,
    restricted: row.restricted,
    internal: row.internal,
    newModels: newModelMode(row.newModels),
    concurrency: concurrencyOf(row),
    usageCeiling: usageCeilingOf(row),
    assignments: assignmentTargets(row.assignments ?? []),
    signIn: signInOf(row),
    connect: connectOf(row),
    sharedVia: row.subAdd ? row.subAdd.label : null,
    manageActive: Boolean(row.subAdd?.manageHash),
    lastUsedAt: row.login?.lastUsedAt?.toISOString() ?? null,
    discovered: discoveredOf(row.discovered),
    policy: policyOf(row),
    vertex: row.kind === "vertex" ? vertexView(row) : null,
  };
}

export function providerRecords(q: Queryable = db) {
  return q.orm.public.ProviderConnection.include("login", (login) => login.select("account", "plan", "status", "lastUsedAt"))
    .include("assignments", (assignments) =>
      assignments
        .select("orgId", "teamId", "projectId", "memberId", "keyId")
        .include("org", (org) => org.select("alias"))
        .include("team", (team) => team.select("alias"))
        .include("project", (project) => project.select("alias"))
        .include("member", (member) => member.select("name", "email"))
        .include("key", (key) => key.select("keyAlias", "prefix"))
        .orderBy((assignment) => assignment.createdAt.asc()),
    )
    .include("subAdd", (subAdd) => subAdd.select("label", "manageHash"))
    .include("connect", (connect) => connect.select("linkId", "account", "plan", "status").include("link"));
}

export async function loadProviderRecord(id: string, q: Queryable = db) {
  const row = await providerRecords(q).where({ id }).first();
  if (!row) throw new Error("NOT_FOUND");
  return row;
}

type LoginData = ReturnType<typeof loginData>;

export async function saveProviderLogin(q: Queryable, providerId: string, login: LoginData): Promise<void> {
  await atomic.upsertIncrement(q, "ProviderLogin", {
    create: { providerId, ...login } as RowInput<"ProviderLogin">,
    conflictOn: { providerId },
    set: login,
    add: { version: 1 },
  });
}

function signInCredential(raw: string | undefined, uid: string, kind: string): SignInCredential | null {
  if (!raw) return null;
  const credential = openCredential(raw, uid, kind);
  if (!credential) throw new Error("SIGN_IN_EXPIRED");
  return credential;
}

function credentialLogin(credential: SignInCredential | null) {
  if (!credential) return null;
  return loginData(credential.session);
}

async function supersededBy(credential: SignInCredential | null, actor: string): Promise<string[]> {
  if (!credential) return [];
  return pruneSupersededLogins(actor);
}

function concurrencyOf(row: ProviderRecord): ProviderConcurrencyView {
  return {
    limit: row.maxConcurrency ?? null,
    adaptive: row.adaptiveConcurrency === true,
    defaultLimit: defaultConcurrency(row.kind),
  };
}

function parseConcurrency(raw: unknown): { maxConcurrency?: number | null; adaptiveConcurrency?: boolean } {
  if (raw === undefined) return {};
  const parsed = providerConcurrencySchema.safeParse(raw);
  if (!parsed.success) throw new Error("VALIDATION");
  const { limit, adaptive } = parsed.data;
  return {
    ...(limit === undefined ? {} : { maxConcurrency: limit }),
    ...(adaptive === undefined ? {} : { adaptiveConcurrency: adaptive }),
  };
}

function usageCeilingOf(row: Pick<ProviderRecord, "usageCeiling">): number {
  return row.usageCeiling ?? USAGE_CEILING_MAX;
}

function parseUsageCeiling(raw: unknown, kind: string): number | undefined {
  if (raw === undefined) return undefined;
  const parsed = usageCeilingSchema.safeParse(raw);
  if (!parsed.success) throw new Error("VALIDATION");
  if (!isSignInKind(kind) && parsed.data !== USAGE_CEILING_MAX) throw new Error("VALIDATION");
  return parsed.data;
}

function policyOf(row: ProviderRecord): ProviderPolicyInput {
  return {
    zdr: row.zdr,
    retentionDays: row.zdr ? 0 : row.retentionDays,
    region: row.region,
    noTraining: row.zdr || row.noTraining,
  };
}

function parseNewModels(raw: unknown): NewModelMode | undefined {
  if (raw === undefined) return undefined;
  const mode = NEW_MODEL_MODES.find((item) => item === raw);
  if (!mode) throw new Error("VALIDATION");
  return mode;
}

function parsePolicy(raw: unknown): ProviderPolicyInput {
  const parsed = providerPolicySchema.safeParse(raw ?? {});
  if (!parsed.success) throw new Error("VALIDATION");
  const policy = parsed.data;
  return policy.zdr ? { ...policy, retentionDays: 0, noTraining: true } : policy;
}

export function providerAuditAfter(row: ProviderRecord, extra?: Record<string, unknown>) {
  return {
    name: row.name,
    kind: row.kind,
    baseUrl: row.baseUrl,
    policy: policyOf(row),
    internal: row.internal,
    newModels: newModelMode(row.newModels),
    concurrency: auditConcurrency(row),
    usageCeiling: usageCeilingOf(row),
    ...extra,
  };
}

function auditConcurrency(row: ProviderRecord) {
  return {
    limit: row.maxConcurrency ?? null,
    adaptive: row.adaptiveConcurrency === true,
    effective: concurrencyLimit(row.kind, row.maxConcurrency),
  };
}

function parseVertexTarget(raw: unknown): Partial<VertexTarget> | undefined {
  if (raw === undefined) return undefined;
  const parsed = vertexTargetSchema.safeParse(raw);
  if (!parsed.success) throw new Error("VALIDATION");
  return parsed.data;
}

function validBaseUrl(value: string, current?: string): string {
  if (current !== undefined && value === current) return current;
  return upstreamBaseUrl(value);
}

async function listConnected() {
  const rows = await providerRecords()
    .orderBy((provider) => provider.createdAt.desc())
    .all();
  return rows.map(publicProvider);
}

export async function loadProviders() {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_READ);
  return { connected: await listConnected(), canManage: hasPerm(session.permissions, PERMISSIONS.PROVIDERS_MANAGE) };
}

export async function loadProviderConsole(): Promise<ProvidersPage> {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_READ);
  const [connected, presets] = await Promise.all([
    listConnected(),
    hasPerm(session.permissions, PERMISSIONS.MODELS_READ) ? providerPresetUsage() : null,
  ]);
  return {
    connected,
    canManage: hasPerm(session.permissions, PERMISSIONS.PROVIDERS_MANAGE),
    canSeeKeyUsage: hasPerm(session.permissions, PERMISSIONS.SPEND_READ_ALL),
    presets,
  };
}

export async function createProvider(input: {
  name: string;
  kind: string;
  baseUrl: string;
  apiKey: string;
  signIn?: string;
  policy?: ProviderPolicyInput;
  vertex?: Partial<VertexTarget>;
  internal?: boolean;
  newModels?: NewModelMode;
  concurrency?: ProviderConcurrency;
  usageCeiling?: number;
}) {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  const kind = input.kind.trim();
  if (!KNOWN_KINDS.has(kind)) throw new Error("UNKNOWN_PROVIDER_KIND");
  const newModels = parseNewModels(input.newModels) ?? DEFAULT_NEW_MODEL_MODE;
  const concurrency = parseConcurrency(input.concurrency);
  const usageCeiling = parseUsageCeiling(input.usageCeiling, kind);
  const spec = specFor(kind);
  const signedIn = isSignInKind(kind);
  if (signedIn && input.internal === true) throw new Error("INTERNAL_SIGN_IN");
  const credential = signedIn ? signInCredential(input.signIn, session.user.id, kind) : null;
  if (signedIn && !credential) throw new Error("SIGN_IN_REQUIRED");
  const vertex =
    kind === "vertex" ? vertexConnection({ credential: input.apiKey, target: parseVertexTarget(input.vertex), baseUrl: input.baseUrl }) : null;
  const apiKey = signedIn ? "" : input.apiKey.trim();
  const baseUrl = signedIn ? "" : (vertex?.baseUrl ?? input.baseUrl.trim());
  const login = credentialLogin(credential);
  const existing = credential && isSignInKind(kind) ? await matchingConnection(kind, credential.session) : null;
  const id =
    existing && login
      ? await db.transaction(async (tx) => {
          if (spec?.default_base_url) {
            await tx.orm.public.ProviderConnection.where({ id: existing }).update({ baseUrl: spec.default_base_url });
          }
          await saveProviderLogin(tx, existing, login);
          return existing;
        })
      : (
          await db.orm.public.ProviderConnection.create({
            name: input.name.trim() || spec?.name || kind,
            kind,
            baseUrl: validBaseUrl(baseUrl || spec?.default_base_url || ""),
            apiKey: vertex ? vertex.apiKey : apiKey ? seal(apiKey) : "",
            internal: input.internal === true,
            newModels,
            ...concurrency,
            ...(usageCeiling === undefined ? {} : { usageCeiling }),
            ...parsePolicy(input.policy),
            ...(login ? { login: (relation) => relation.create(login) } : {}),
          })
        ).id;
  const row = await loadProviderRecord(id);
  const outcome = existing ? "updated" : "created";
  if (existing) await reactivateAccount(row.id);
  await writeAudit({
    actor: session.user.id,
    action: "provider.connect",
    objectType: "provider",
    objectId: row.id,
    after: providerAuditAfter(row, credential ? { outcome, signInAccount: credential.session.account } : undefined),
  });
  await scheduleCatalogTask({ task: "provider", providerId: row.id });
  const superseded = await supersededBy(credential, session.user.id);
  return { provider: publicProvider(row), outcome, superseded };
}

function updateAction(wasEnabled: boolean, enabled: boolean): string {
  if (wasEnabled === enabled) return "provider.update";
  return enabled ? "provider.resume" : "provider.pause";
}

export async function updateProvider(input: {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  enabled?: boolean;
  signIn?: string;
  policy?: ProviderPolicyInput;
  vertex?: Partial<VertexTarget>;
  internal?: boolean;
  newModels?: NewModelMode;
  concurrency?: ProviderConcurrency;
  usageCeiling?: number;
}) {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  const newModels = parseNewModels(input.newModels);
  const concurrency = parseConcurrency(input.concurrency);
  const existing = await db.orm.public.ProviderConnection.where({ id: input.id })
    .include("connect", (connect) => connect.select("linkId"))
    .first();
  if (!existing) throw new Error("NOT_FOUND");
  const usageCeiling = parseUsageCeiling(input.usageCeiling, existing.kind);
  const signedIn = isSignInKind(existing.kind);
  if (signedIn && input.internal === true) throw new Error("INTERNAL_SIGN_IN");
  if (existing.connect && (input.signIn || input.apiKey.trim())) throw new Error("CONNECT_ACCOUNT");
  const credential = signedIn ? signInCredential(input.signIn, session.user.id, existing.kind) : null;
  const vertex =
    existing.kind === "vertex" && !existing.connect
      ? vertexConnection({
          credential: input.apiKey,
          target: parseVertexTarget(input.vertex),
          baseUrl: input.baseUrl,
          currentBaseUrl: existing.baseUrl,
        })
      : null;
  const apiKey = signedIn ? "" : vertex ? vertex.apiKey : input.apiKey.trim();
  const baseUrl = existing.connect
    ? existing.baseUrl
    : signedIn
      ? (specFor(existing.kind)?.default_base_url ?? existing.baseUrl)
      : (vertex?.baseUrl ?? input.baseUrl.trim());
  const login = credentialLogin(credential);
  await db.transaction(async (tx) => {
    const updated = await tx.orm.public.ProviderConnection.where({ id: input.id }).update({
      name: input.name.trim() || existing.name,
      baseUrl: validBaseUrl(baseUrl || existing.baseUrl, existing.baseUrl),
      ...(apiKey ? { apiKey: vertex ? apiKey : seal(apiKey) } : {}),
      ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
      ...(input.internal === undefined ? {} : { internal: input.internal }),
      ...(newModels === undefined ? {} : { newModels }),
      ...concurrency,
      ...(usageCeiling === undefined ? {} : { usageCeiling }),
      ...(input.policy ? parsePolicy(input.policy) : {}),
    });
    if (!updated) throw new Error("NOT_FOUND");
    if (login) await saveProviderLogin(tx, input.id, login);
  });
  const row = await loadProviderRecord(input.id);
  const resumed = !existing.enabled && row.enabled;
  if (vertex) forgetVertexToken(row.id);
  if (resumed || apiKey || credential) await reactivateAccount(row.id);
  await writeAudit({
    actor: session.user.id,
    action: updateAction(existing.enabled, row.enabled),
    objectType: "provider",
    objectId: row.id,
    before: {
      enabled: existing.enabled,
      internal: existing.internal,
      newModels: newModelMode(existing.newModels),
      usageCeiling: usageCeilingOf(existing),
    },
    after: providerAuditAfter(row, {
      enabled: row.enabled,
      keyReplaced: Boolean(apiKey),
      ...(credential ? { signInAccount: credential.session.account } : {}),
    }),
  });
  if (apiKey || credential || row.baseUrl !== existing.baseUrl) {
    await scheduleCatalogTask({ task: "provider", providerId: row.id });
  } else if (row.newModels !== existing.newModels) {
    await scheduleCatalogTask({ task: "rebuild" });
  }
  const superseded = await supersededBy(credential, session.user.id);
  return { provider: publicProvider(row), outcome: "updated" as const, superseded };
}

export async function relinkProvider(input: { id: string; signIn: string }) {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  if (typeof input?.id !== "string" || !input.id) throw new Error("MISSING_ID");
  const existing = await db.orm.public.ProviderConnection.where({ id: input.id })
    .select("id", "kind")
    .include("login", (login) => login.select("account", "plan", "tokens"))
    .include("connect", (connect) => connect.select("linkId"))
    .first();
  if (!existing) throw new Error("NOT_FOUND");
  if (!isSignInKind(existing.kind)) throw new Error("UNKNOWN_PROVIDER_KIND");
  if (existing.connect) throw new Error("CONNECT_ACCOUNT");
  const credential = signInCredential(input.signIn, session.user.id, existing.kind);
  if (!credential) throw new Error("SIGN_IN_REQUIRED");
  if (!sameSignInAccount(existing.id, existing.login, credential.session)) throw new Error("SIGN_IN_OTHER_ACCOUNT");
  const login = loginData(credential.session);
  const baseUrl = specFor(existing.kind)?.default_base_url;
  await db.transaction(async (tx) => {
    if (baseUrl) await tx.orm.public.ProviderConnection.where({ id: existing.id }).update({ baseUrl });
    await saveProviderLogin(tx, existing.id, login);
  });
  const row = await loadProviderRecord(existing.id);
  await restartAccount(row.id);
  await writeAudit({
    actor: session.user.id,
    action: "provider.relink",
    objectType: "provider",
    objectId: row.id,
    before: { signInAccount: existing.login?.account ?? "", plan: existing.login?.plan ?? "" },
    after: providerAuditAfter(row, { signInAccount: credential.session.account, plan: credential.session.plan }),
  });
  await scheduleCatalogTask({ task: "provider", providerId: row.id });
  const superseded = await pruneSupersededLogins(session.user.id);
  return { provider: publicProvider(row), superseded };
}

export async function loadProviderLimits(input: {
  id: string;
  refresh?: boolean;
}): Promise<{ limits: SubscriptionLimits | null; item: LimitSnapshot | null; refresh?: LimitRefreshOutcome }> {
  await requirePlatformPermission(PERMISSIONS.PROVIDERS_READ);
  const row = await db.orm.public.ProviderConnection.where({ id: input.id })
    .select("id", "kind", "apiKey", "enabled")
    .include("login", (login) => login.select("status", "version"))
    .include("connect", (connect) => connect.select("linkId"))
    .first();
  if (!row) throw new Error("NOT_FOUND");
  if (!reportsLimits(row.kind)) return { limits: null, item: null };
  if (row.connect) {
    const synced = input.refresh === true ? await syncConnectLink(row.connect.linkId, "console") : undefined;
    const item = await readLimitSnapshot(row.id);
    const refresh = synced === undefined ? undefined : synced?.status === "active" ? "refreshed" : synced ? "failed" : "pending";
    return { limits: item?.limits ?? null, item, ...(refresh ? { refresh } : {}) };
  }
  if (row.login?.status !== "active") throw new Error("SIGN_IN_EXPIRED");
  const account = { id: row.id, kind: row.kind, apiKey: row.apiKey, enabled: row.enabled, loginVersion: row.login.version };
  const refresh = input.refresh === true ? (await refreshAccountsLimits([account], { live: true }))[row.id] : undefined;
  const item = await readLimitSnapshot(row.id);
  if (item?.error && !item.limits) throw new Error(item.error);
  return { limits: item?.limits ?? null, item, ...(refresh ? { refresh } : {}) };
}

export async function loadSubscriptionLimits(input: { refresh?: boolean } = {}): Promise<LimitSnapshotList> {
  await requirePlatformPermission(PERMISSIONS.PROVIDERS_READ);
  const refresh = input.refresh === true ? await refreshAccountsLimits(await pollAccounts(), { caps: await currentRefreshCaps() }) : undefined;
  if (input.refresh === true) await syncDueConnectLinks(Date.now(), MANUAL_REFRESH_GAP_MS);
  const at = Date.now();
  return { at, items: await readLimitSnapshots(undefined, at), ...(refresh ? { refresh } : {}) };
}

export async function startSignIn(kind: string): Promise<SignInStart> {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  if (!isSignInKind(kind)) throw new Error("UNKNOWN_PROVIDER_KIND");
  const method = signInMethod(kind);
  const device = await startAuthorization(kind);
  return {
    method,
    ticket: sealTicket(session.user.id, device),
    verificationUrl: device.verificationUrl,
    userCode: device.userCode,
    interval: device.interval,
    expiresIn: device.expiresIn,
  };
}

export async function pollSignIn(input: { ticket: string; interval: number }): Promise<SignInPollResult> {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  const ticket = openTicket(input.ticket, session.user.id);
  if (!ticket) throw new Error("SIGN_IN_EXPIRED");
  const polled = await pollDeviceCode(ticket.grant);
  if (polled.state === "denied") throw new Error("SIGN_IN_DENIED");
  if (polled.state === "expired") throw new Error("SIGN_IN_EXPIRED");
  if (polled.state === "pending") {
    const interval = Math.max(ticket.interval, Math.round(input.interval) || ticket.interval);
    return { state: "pending", interval: polled.slowDown ? interval + SLOW_DOWN_STEP_S : interval };
  }
  return {
    state: "done",
    credential: sealCredential(session.user.id, ticket.grant.kind, polled.session),
    account: polled.session.account,
    plan: polled.session.plan,
  };
}

export async function completeSignIn(input: { ticket: string; code: string }): Promise<SignInPollResult> {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  const ticket = openTicket(input.ticket, session.user.id);
  if (!ticket) throw new Error("SIGN_IN_EXPIRED");
  if (!isCodeGrant(ticket.grant)) throw new Error("SIGN_IN_FAILED");
  const completed = await completeAuthorization(ticket.grant, input.code);
  return {
    state: "done",
    credential: sealCredential(session.user.id, ticket.grant.kind, completed),
    account: completed.account,
    plan: completed.plan,
  };
}

export async function deleteProvider(id: string, options: { models?: string[] } = {}) {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  if (!id) throw new Error("MISSING_ID");
  const parsed = providerRemovalSchema.safeParse(options);
  if (!parsed.success) throw new Error("VALIDATION");
  const { models } = parsed.data;
  if (models.length) await requirePlatformPermission(PERMISSIONS.MODELS_MANAGE);
  const existing = await db.orm.public.ProviderConnection.where({ id })
    .select("id")
    .include("connect", (connect) => connect.select("linkId"))
    .first();
  if (!existing) throw new Error("NOT_FOUND");
  if (existing.connect) throw new Error("CONNECT_ACCOUNT");
  const result = await removeProviderConnection(id, (tx, emptyGroups) =>
    removeModelGroups(
      tx,
      session.user.id,
      models.filter((alias) => emptyGroups.includes(alias)),
    ),
  );
  if (result.deletedGroups.length) forgetRemovedGroups();
  await writeAudit({
    actor: session.user.id,
    action: "provider.delete",
    objectType: "provider",
    objectId: result.row.id,
    after: providerAuditAfter(result.row, {
      removedRoutes: result.routes,
      removedGroups: result.removedGroups,
      emptyGroups: result.emptyGroups,
      deletedGroups: result.deletedGroups,
    }),
  });
  await scheduleCatalogTask({ task: "rebuild" });
  return {
    id: result.row.id,
    removedRoutes: result.routes,
    removedGroups: result.removedGroups,
    emptyGroups: result.emptyGroups,
    deletedGroups: result.deletedGroups,
  };
}

async function currentProviderRecord(id: string, actor: string) {
  const row = await loadProviderRecord(id);
  if (!row.connect) return row;
  await refreshConnectAccount(row.connect.linkId, actor);
  return loadProviderRecord(id);
}

export async function discoverProvider(id: string) {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  const row = await currentProviderRecord(id, session.user.id);
  const refreshed = await refreshProviderModels(row, session.user.id);
  if (refreshed.diff.changed) await scheduleCatalogTask({ task: "rebuild" });
  const provider = publicProvider({
    ...refreshed.provider,
    login: row.login,
    assignments: row.assignments,
    subAdd: row.subAdd,
    connect: row.connect,
  });
  const [targets, groups] = await Promise.all([catalogTargets(row.id), db.orm.public.ModelGroup.select("alias").all()]);
  const known = new Set(groups.map((group) => group.alias));
  const models: ImportCandidate[] = provider.discovered.map((model) => {
    const alias = targets.get(model.id)?.alias ?? "";
    return { id: model.id, name: model.name, alias, exists: known.has(alias) };
  });
  return { provider, models };
}

export async function importProviderModels(input: { id: string; models: string[]; strategy?: string }) {
  const session = await requirePlatformPermission(PERMISSIONS.PROVIDERS_MANAGE);
  const row = await providerRecords().where({ id: input.id }).first();
  if (!row) throw new Error("NOT_FOUND");
  let current: ProviderSyncRecord = row;

  let discovered = discoveredOf(row.discovered);
  if (discovered.length === 0) {
    current = (await refreshProviderModels(row, session.user.id)).provider;
    discovered = discoveredOf(current.discovered);
  }
  const byId = new Map(discovered.map((m) => [m.id, m]));
  let ids = input.models.filter(Boolean);
  if (ids.length === 0) ids = discovered.map((m) => m.id);
  if (ids.length > 200) ids = ids.slice(0, 200);
  const strategy = input.strategy?.trim() || "cost_lowest";
  const targets = await catalogTargets(row.id);
  let added = 0;
  let updated = 0;
  for (const modelId of ids) {
    const target = targets.get(modelId) ?? {
      providerId: row.id,
      upstreamId: modelId,
      alias: baseName(modelId),
      vendor: vendorOf(row.kind, modelId),
      name: "",
    };
    if (!target.alias) continue;
    const info = byId.get(modelId) ?? {
      id: modelId,
      name: modelId,
      ownedBy: row.kind,
      contextLength: 0,
      costInputPer1k: 0,
      costOutputPer1k: 0,
      priceSource: "none",
    };
    const outcome = await addRoute({
      provider: row,
      model: info,
      alias: target.alias,
      vendor: target.vendor,
      displayName: target.name,
      strategy,
    });
    await markRouted(target);
    if (outcome === "updated") updated += 1;
    else added += 1;
  }
  await writeAudit({
    actor: session.user.id,
    action: "provider.import",
    objectType: "provider",
    objectId: row.id,
    after: providerAuditAfter(row, { added, updated, strategy }),
  });
  return {
    provider: publicProvider({ ...current, login: row.login, assignments: row.assignments, subAdd: row.subAdd, connect: row.connect }),
    added,
    updated,
    strategy,
  };
}
