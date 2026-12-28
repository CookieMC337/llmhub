import assert from "node:assert/strict";
import { afterAll, test } from "bun:test";
import { changeOwnPassword } from "@/lib/auth/account-security";
import { SESSION_COOKIE } from "@/lib/auth/cookie";
import { sessionAccessKey } from "@/lib/auth/console-scope";
import { runAsPrincipal } from "@/lib/auth/delegation";
import { createSession, getSession } from "@/lib/auth/session";
import { loadOverview } from "@/lib/console/overview";
import db from "@/lib/db/prisma";
import { liveSessionAccess } from "@/lib/updates/live-stream";
import { closeDatabase } from "./support/database";
import { sessionOf, TestData } from "./support/fixtures";
import { cookies } from "./support/next-request.mjs";

afterAll(closeDatabase);

test("the dashboard only counts its own keys and applies current temporary budget increases", async () => {
  const data = new TestData();
  try {
    const org = await data.org({ maxBudget: 100 });
    const other = await data.org();
    const user = await data.user({ orgId: org.id });
    const colleague = await data.user({ orgId: org.id });
    const own = await data.key({ userId: user.id, orgId: org.id, maxBudget: 10 });
    await data.key({ userId: colleague.id, orgId: org.id });
    await data.key({ orgId: other.id });
    await db.orm.public.VirtualKey.where({ id: own.id }).update({ spend: "9" });
    await db.orm.public.Organization.where({ id: org.id }).update({ paused: true, spend: "85" });
    const viewer = sessionOf(user, { permissions: ["keys:read", "tenancy:read"] });
    const page = await runAsPrincipal(viewer, loadOverview);
    assert.deepEqual(page.keys, { total: 1, active: 0 });
    assert.equal(page.providers, null);
    assert.equal(page.today, null);
    assert.deepEqual(page.attention.map((item) => item.id).sort(), [`company:${org.id}`, `key:${own.id}`]);
    const until = new Date(Date.now() + 60_000);
    await db.orm.public.TempBudget.create({ entityType: "key", entityId: own.id, amount: "5", until });
    await db.orm.public.TempBudget.create({ entityType: "org", entityId: org.id, amount: "20", until });
    await db.orm.public.Organization.where({ id: org.id }).update({ paused: false });
    const updated = await runAsPrincipal(viewer, loadOverview);
    assert.deepEqual(updated.attention, []);
    assert.deepEqual(updated.keys, { total: 1, active: 1 });
    const manager = sessionOf(user, { permissions: ["keys:read", "keys:read-all"] });
    assert.deepEqual((await runAsPrincipal(manager, loadOverview)).keys, { total: 2, active: 2 });
  } finally {
    await data.cleanup();
  }
});

test("web stream rechecks distinguish accounts and reject wrong session kinds, expired sign-in proof and revocation", async () => {
  const data = new TestData();
  try {
    const user = await data.user();
    const other = await data.user();
    const session = await createSession(user.id, "TOTP", { ipAddress: null, userAgent: null });
    const jar = await cookies();
    jar.set(SESSION_COOKIE, session.cookie);
    const viewer = await getSession();
    jar.delete(SESSION_COOKIE);
    assert.equal(viewer.error, false);
    assert.equal(viewer.user.id, user.id);
    for (const field of ["password", "spend", "maxBudget", "externalId"]) assert.equal(Object.hasOwn(viewer.user, field), false);
    const check = () => liveSessionAccess(null)(session.id, Date.now());
    const access = await check();
    assert.ok(access);
    assert.equal(access.key, sessionAccessKey(sessionOf(user)));
    assert.notEqual(access.key, sessionAccessKey(sessionOf(other)));
    assert.equal(access.key.includes(user.id), false);
    const change = db.orm.public.Session.where({ id: session.id });
    await change.update({ kind: "app" });
    assert.equal(await check(), null);
    await change.update({ kind: "web", secondFactor: "SSO", createdAt: new Date(Date.now() - 2 * 86_400_000) });
    assert.equal(await check(), null);
    await change.update({ secondFactor: "TOTP" });
    assert.ok(await check());
    await db.orm.public.User.where({ id: user.id }).update({ blocked: true });
    assert.equal(await check(), null);
    await db.orm.public.User.where({ id: user.id }).update({ blocked: false });
    await change.deleteAndCount();
    assert.equal(await check(), null);
    await assert.rejects(changeOwnPassword(viewer, { currentPassword: "old", newPassword: "Fresh-Test-4Uf2" }), /Unauthorized/);
  } finally {
    await data.cleanup();
  }
});
