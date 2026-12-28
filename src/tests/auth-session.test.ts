import { recordedDb } from "./support/recorded-db";
import { redirectOf, sessionRow, signedIn } from "./support/console-session";
import { setRequest } from "./support/next-headers-stub";
import assert from "node:assert/strict";
import { test } from "bun:test";
import { SESSION_COOKIE, SESSION_IDLE_TTL_MS, SSO_UNVERIFIED_LIMIT_MS } from "@/lib/auth/cookie";
import { runAsPrincipal } from "@/lib/auth/delegation";
import {
  requireActor,
  requireAuth,
  requireInteractiveSession,
  requirePermission,
  requirePlatformPermission,
  requireSession,
} from "@/lib/auth/guards";
import { companyOf } from "@/lib/auth/scope";
import { getSession, SSO_RECHECK } from "@/lib/auth/session";
import { setWorkspace } from "@/lib/auth/workspace";
import { WORKSPACE_COOKIE } from "@/lib/auth/workspace-cookie";
import type { AuthenticatedSession } from "@/types/auth";

const company = "orgworkspace";

test("outside a render every guard sees current permissions, workspace and revocation", async () => {
  await signedIn();
  let row: ReturnType<typeof sessionRow> | null = sessionRow(["tenancy:read", "settings:read"]);
  recordedDb.reset({
    Session: { first: () => row },
    Organization: { first: () => ({ id: company, alias: "Company" }) },
  });
  assert.equal(companyOf(await requirePlatformPermission("settings:read")), null);
  await setWorkspace(company);
  await assert.rejects(requirePlatformPermission("settings:read"), /PLATFORM_ONLY/);
  assert.equal(companyOf(await requireSession()), company);

  row = sessionRow(["tenancy:read", "settings:read"], { orgId: "orgmember" });
  const member = await requireAuth();
  assert.equal(companyOf(member), "orgmember");
  assert.equal(member.workspaceOrgId, null);
  await assert.rejects(requirePermission("settings:read"), /FORBIDDEN/);
  await assert.rejects(setWorkspace(""), /FORBIDDEN/);
  row = null;
  await assert.rejects(requireSession(), /Unauthorized/);
  assert.equal(await redirectOf(requireAuth), "/internal-api/account/expired");
});

test("delegated guards cannot fall back to an active browser session", async () => {
  await signedIn();
  recordedDb.reset({ Session: { first: () => sessionRow([], { isOwner: true }) } });
  const web = await requireSession();
  const key: AuthenticatedSession = {
    ...web,
    isOwner: false,
    sessionKind: undefined,
    secondFactor: "MANAGEMENT_KEY",
    permissions: ["keys:read"],
  };
  await runAsPrincipal(key, async () => {
    assert.equal(await requirePermission("keys:read"), key);
    await assert.rejects(requirePermission("keys:manage"), /FORBIDDEN/);
    await assert.rejects(requireInteractiveSession(), /Unauthorized/);
    await assert.rejects(requireSession(), /Unauthorized/);
    await assert.rejects(setWorkspace(company), /Unauthorized/);
    assert.deepEqual(await getSession(), { error: true, message: "Unauthorized" });
  });
  const app: AuthenticatedSession = { ...key, sessionKind: "app", secondFactor: "PASSKEY" };
  await runAsPrincipal(app, async () => {
    assert.equal(await requireActor(), app);
    assert.equal(await requireInteractiveSession(), app);
    await assert.rejects(requireSession(), /Unauthorized/);
  });
  assert.equal(recordedDb.calls.length, 1);
  assert.equal((await requireSession()).isOwner, true);
});

test("invalid or stale sessions fail before activity updates or workspace resolution", async () => {
  setRequest({ cookies: { [SESSION_COOKIE]: "invalid" } });
  recordedDb.reset();
  assert.equal((await getSession()).error, true);
  assert.deepEqual(recordedDb.calls, []);

  await signedIn({ [WORKSPACE_COOKIE]: company });
  const base = sessionRow(["tenancy:read"]);
  const now = Date.now();
  const due = new Date(now - SSO_UNVERIFIED_LIMIT_MS);
  for (const change of [
    { secondFactor: "" },
    { secondFactor: "PASSWORD" },
    { expiresAt: new Date(now) },
    { lastActive: new Date(now - SESSION_IDLE_TTL_MS - 1) },
    { user: { ...base.user, blocked: true } },
    { user: null },
  ]) {
    recordedDb.reset({ Session: { first: () => ({ ...base, lastActive: due, ...change }) } });
    assert.deepEqual(await getSession(), { error: true, message: "Unauthorized" });
    assert.equal(recordedDb.calls.length, 1);
  }
  recordedDb.reset({
    Session: { first: () => ({ ...base, lastActive: due, secondFactor: "SSO", sso: { validatedAt: due, refreshToken: null } }) },
  });
  assert.deepEqual(await getSession(), { error: true, message: SSO_RECHECK });
  assert.equal(await redirectOf(requireAuth), "/sso/login?prompt=none");
  assert.equal(recordedDb.called("Session", "update").length, 0);
  assert.equal(recordedDb.called("Organization").length, 0);
});
