import "server-only";
import db from "@/lib/db/prisma";
import { viewerAccessKey } from "@/lib/auth/console-scope";
import { localSessionRefused } from "@/lib/auth/local-sign-in";
import { SESSION_FACTORS, ssoRecheckDueAt } from "@/lib/auth/session";
import { sessionIdleTtl } from "@/lib/auth/session-kind";
import { validWorkspaceOrgId } from "@/lib/auth/workspace-cookie";
import { mobileAppSettings, roleAllowed } from "@/lib/settings/mobile-app";
import { effectivePermissions, hasPerm, PERMISSIONS, switchesWorkspace } from "@/lib/auth/permissions";
import { spendScopeFor } from "@/lib/auth/scope";
import { errorFields } from "@/lib/logging/format";
import { logger } from "@/lib/logging/logger";
import { holdLiveStream, subscribeLive } from "@/lib/updates/live";
import { LIVE_FEEDS } from "@/lib/updates/live-feeds";
import { subscribeTopic } from "@/lib/updates/live-topics";
import { updaterSnapshot } from "@/lib/updates/updater-store";
import { livePayload } from "@/lib/updates/updater-view";
import type { Permission, SessionKind } from "@/types/auth";
import type { LiveFeed, LiveTopic, LiveViewer } from "@/types/live";
import type { SpendScope } from "@/types/structure";
import type { UpdaterSnapshot } from "@/types/updates";

export const LIVE_HEARTBEAT_MS = 15_000;
export const LIVE_RETRY_MS = 3_000;
export const LIVE_ACCESS_RECHECK_MS = 15_000;

export const LIVE_HEADERS: Record<string, string> = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  "X-Accel-Buffering": "no",
};

export type LiveAccess = { canRead: boolean; canManage: boolean; viewer: LiveViewer; key: string };

export function liveAccess(permissions: readonly Permission[], scope: SpendScope = {}, key = ""): LiveAccess {
  return {
    canRead: hasPerm(permissions, PERMISSIONS.SETTINGS_READ),
    canManage: hasPerm(permissions, PERMISSIONS.SETTINGS_MANAGE),
    viewer: { permissions: [...permissions], scope },
    key,
  };
}

export function sseEvent(event: string, data: string): string {
  return `event: ${event}\ndata: ${data}\n\n`;
}

async function liveSession(sessionId: string, kind: SessionKind, now: number, workspaceOrgId: string | null = null) {
  const row = await db.orm.public.Session.where({ id: sessionId, kind })
    .select("lastActive", "expiresAt", "secondFactor", "createdAt", "workspaceOrgId")
    .include("sso", (sso) => sso.select("refreshToken", "validatedAt"))
    .include("user", (user) =>
      user
        .select("id", "blocked", "isOwner", "orgId", "roleId", "emergencyAccess", "externalId")
        .include("identities", (identity) => identity.select("issuer"))
        .include("role", (role) => role.select("permissions")),
    )
    .first();
  const user = row?.user;
  if (!row || !user || user.blocked || row.expiresAt.getTime() <= now || now - row.lastActive.getTime() > sessionIdleTtl(kind)) return null;
  if (!SESSION_FACTORS.some((factor) => factor === row.secondFactor)) return null;
  if (row.secondFactor === "SSO") {
    const due = ssoRecheckDueAt(row.sso, row.createdAt);
    if (due && due.getTime() <= now) return null;
  } else if (await localSessionRefused(user)) return null;
  const permissions = effectivePermissions({
    isOwner: user.isOwner,
    rolePermissions: user.role?.permissions ?? [],
    orgId: user.orgId,
  });
  const switches = switchesWorkspace({ isOwner: user.isOwner, orgId: user.orgId, permissions });
  const workspace = kind === "app" ? await validWorkspaceOrgId(switches, row.workspaceOrgId) : workspaceOrgId;
  if (kind === "app" && switches && row.workspaceOrgId && !workspace) return null;
  const scope = spendScopeFor({
    company: switches ? workspace : user.orgId,
    seesAll: hasPerm(permissions, PERMISSIONS.SPEND_READ_ALL),
    userId: user.id,
  });
  return { user, access: liveAccess(permissions, scope, viewerAccessKey(user, permissions, kind)) };
}

export function liveSessionAccess(workspaceOrgId: string | null) {
  return async (sessionId: string, now: number): Promise<LiveAccess | null> => {
    const session = await liveSession(sessionId, "web", now, workspaceOrgId);
    return session?.access ?? null;
  };
}

export function appLiveSessionAccess(companyId: string | null) {
  return async (sessionId: string, now: number): Promise<LiveAccess | null> => {
    const [session, policy] = await Promise.all([liveSession(sessionId, "app", now), mobileAppSettings()]);
    if (!session || !policy.enabled || !roleAllowed(policy, session.user)) return null;
    return (session.access.viewer.scope.orgId ?? null) === companyId ? session.access : null;
  };
}

function closeQuietly(controller: ReadableStreamDefaultController<Uint8Array>): boolean {
  try {
    controller.close();
    return true;
  } catch {
    return false;
  }
}

export function liveStream(input: {
  sessionId: string;
  kind?: SessionKind;
  access: LiveAccess;
  signal: AbortSignal;
  topics?: readonly LiveTopic[];
  workspaceOrgId?: string | null;
  heartbeatMs?: number;
  accessCheckMs?: number;
  loadSnapshot?: () => Promise<UpdaterSnapshot>;
  checkAccess?: (sessionId: string, now: number) => Promise<LiveAccess | null>;
  feeds?: Partial<Record<LiveTopic, LiveFeed<unknown>>>;
}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  const loadSnapshot = input.loadSnapshot ?? (() => updaterSnapshot());
  const app = input.kind === "app";
  const checkAccess =
    input.checkAccess ?? (app ? appLiveSessionAccess(input.access.viewer.scope.orgId ?? null) : liveSessionAccess(input.workspaceOrgId ?? null));
  const feeds = input.feeds ?? LIVE_FEEDS;
  const topics = new Map<LiveTopic, { key: string; stop: () => void }>();
  const pendingEvents: { topic: LiveTopic; key: string; json: string }[] = [];
  let access = input.access;
  let latest: UpdaterSnapshot | null = null;
  let lastSent = "";
  let lastAccess = "";
  let accessCheckedAt = Date.now();
  let checkingAccess = false;
  let closed = false;
  let unsubscribe = () => {};
  let release = () => {};
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | null = null;

  function stop(closeStream: boolean) {
    if (closed) return;
    closed = true;
    for (const topic of topics.values()) topic.stop();
    topics.clear();
    pendingEvents.length = 0;
    unsubscribe();
    release();
    clearInterval(heartbeat);
    input.signal.removeEventListener("abort", onAbort);
    if (closeStream && controllerRef) closeQuietly(controllerRef);
  }

  function onAbort() {
    stop(true);
  }

  function send(text: string) {
    if (closed || !controllerRef) return;
    try {
      controllerRef.enqueue(encoder.encode(text));
    } catch {
      stop(false);
    }
  }

  function deliver(snapshot: UpdaterSnapshot) {
    latest = snapshot;
    if (checkingAccess) return;
    const json = JSON.stringify(livePayload(snapshot, access));
    if (json === lastSent) return;
    lastSent = json;
    send(sseEvent("status", json));
  }

  function sendAccess() {
    if (!access.key) return;
    const json = JSON.stringify({ key: access.key, companyId: app ? undefined : (access.viewer.scope.orgId ?? null) });
    if (json === lastAccess) return;
    lastAccess = json;
    send(sseEvent("access", json));
  }

  function syncTopics() {
    for (const topic of input.topics ?? []) {
      const feed = feeds[topic];
      if (!feed || closed) continue;
      const allowed = hasPerm(access.viewer.permissions, feed.permission) && !(feed.platformOnly && access.viewer.scope.orgId);
      const key = allowed ? feed.scopeKey(access.viewer.scope) : "";
      const current = topics.get(topic);
      if (allowed && current?.key === key) continue;
      if (current) {
        current.stop();
        topics.delete(topic);
      }
      if (!allowed) {
        if (current) send(sseEvent(topic, JSON.stringify({ revoked: true })));
        continue;
      }
      const stopTopic = subscribeTopic(feed, access.viewer.scope, (json) => {
        if (checkingAccess) pendingEvents.push({ topic, key, json });
        else send(sseEvent(topic, json));
      });
      topics.set(topic, { key, stop: stopTopic });
    }
  }

  async function recheckAccess(now: number) {
    if (checkingAccess) {
      stop(true);
      return;
    }
    checkingAccess = true;
    accessCheckedAt = now;
    try {
      const next = await checkAccess(input.sessionId, now);
      if (closed) return;
      if (!next) {
        send(sseEvent("expired", "{}"));
        stop(true);
        return;
      }
      access = next;
      checkingAccess = false;
      sendAccess();
      if (latest) deliver(latest);
      syncTopics();
      for (const { topic, key, json } of pendingEvents) {
        if (topics.get(topic)?.key === key) send(sseEvent(topic, json));
      }
      pendingEvents.length = 0;
    } catch (err) {
      logger.warn("live.access_check_failed", errorFields(err));
      stop(true);
    } finally {
      checkingAccess = false;
    }
  }

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      controllerRef = controller;
      if (input.signal.aborted) {
        stop(true);
        return;
      }
      input.signal.addEventListener("abort", onAbort, { once: true });
      release = holdLiveStream(() => {
        send(sseEvent("restart", "{}"));
        stop(true);
      });
      if (closed) return;
      send(`retry: ${LIVE_RETRY_MS}\n\n`);
      if (!app) sendAccess();
      try {
        deliver(await loadSnapshot());
      } catch (err) {
        logger.warn("live.snapshot_failed", errorFields(err));
      }
      if (closed) return;
      if (app) sendAccess();
      unsubscribe = subscribeLive(deliver);
      syncTopics();
      heartbeat = setInterval(() => {
        const now = Date.now();
        send(sseEvent("ping", String(now)));
        if (now - accessCheckedAt >= (input.accessCheckMs ?? LIVE_ACCESS_RECHECK_MS)) void recheckAccess(now);
      }, input.heartbeatMs ?? LIVE_HEARTBEAT_MS);
    },
    cancel() {
      stop(false);
    },
  });
}
