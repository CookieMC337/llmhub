import assert from "node:assert/strict";
import { test, afterAll } from "bun:test";
import db from "@/lib/db/prisma";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { getEnterprise, normalizeMobileApp, patchEnterprise } from "@/lib/settings/enterprise";
import { appLiveSessionAccess } from "@/lib/updates/live-stream";
import { GET as searchRoute } from "@/app/api/app/v1/search/route";
import { GET as liveRoute } from "@/app/api/app/v1/live/route";
import { GET as logsLiveRoute } from "@/app/api/app/v1/logs/live/route";
import { PUT as workspacePut } from "@/app/api/app/v1/session/workspace/route";
import { appCall as call, signedInWithRole } from "./support/app-api";
import { closeDatabase, uniqueName } from "./support/database";
import { preserveSetting, TestData } from "./support/fixtures";
import type { SearchResult } from "@/types/search";

const P = PERMISSIONS;
const roleIds: string[] = [];

afterAll(async () => {
  if (roleIds.length) await db.orm.public.Role.where((role) => role.id.in(roleIds)).deleteAndCount();
  await closeDatabase();
});

async function search(token: string, q: string) {
  const res = await call(searchRoute, { token, search: `?q=${encodeURIComponent(q)}&limit=20` });
  assert.equal(res.status, 200, JSON.stringify(res));
  return res.data as SearchResult;
}

const kinds = (result: SearchResult) => result.groups.map((group) => group.kind);
const ids = (result: SearchResult, kind: string) => result.groups.find((group) => group.kind === kind)?.items.map((item) => item.id) ?? [];

test("search composes the list services under the caller: each source keeps its own permission and company scope", async () => {
  const data = new TestData();
  try {
    const marker = uniqueName("find").toLowerCase();
    const acme = await db.orm.public.Organization.where({ id: (await data.org()).id }).update({ alias: `${marker}-acme` });
    const globex = await db.orm.public.Organization.where({ id: (await data.org()).id }).update({ alias: `${marker}-globex` });
    assert.ok(acme && globex);
    const acmeTeam = await data.team(acme.id);
    await db.orm.public.Team.where({ id: acmeTeam.id }).update({ alias: `${marker}-dept` });
    const acmeKey = await data.key({ orgId: acme.id });
    const globexKey = await data.key({ orgId: globex.id });
    await db.orm.public.VirtualKey.where({ id: acmeKey.id }).updateAndCount({ keyAlias: `${marker}-acme-key` });
    await db.orm.public.VirtualKey.where({ id: globexKey.id }).updateAndCount({ keyAlias: `${marker}-globex-key` });

    const platform = await signedInWithRole(data, [P.KEYS_READ, P.KEYS_READ_ALL, P.TENANCY_READ, P.USERS_READ], roleIds);
    const company = await signedInWithRole(data, [P.KEYS_READ, P.KEYS_READ_ALL, P.TENANCY_READ], roleIds);
    await db.orm.public.User.where({ id: company.user.id }).update({ orgId: acme.id });
    const nobody = await signedInWithRole(data, [], roleIds);

    const wide = await search(platform.token, marker);
    assert.deepEqual(ids(wide, "key").sort(), [acmeKey.id, globexKey.id].sort());
    assert.deepEqual(ids(wide, "company").sort(), [acme.id, globex.id].sort());
    assert.deepEqual(ids(wide, "department"), [acmeTeam.id]);
    const department = wide.groups.find((group) => group.kind === "department")?.items[0];
    assert.deepEqual(department?.target, { kind: "department", id: acmeTeam.id, params: { companyId: acme.id } });

    const scoped = await search(company.token, marker);
    assert.deepEqual(ids(scoped, "key"), [acmeKey.id], "a company user never finds another company's key");
    assert.deepEqual(ids(scoped, "company"), [acme.id]);
    assert.equal(kinds(scoped).includes("console-user"), false, "console users need users:read on the platform");

    assert.deepEqual((await search(nobody.token, marker)).groups, [], "sources the caller may not read contribute nothing");
    const short = await call(searchRoute, { token: nobody.token, search: "?q=x" });
    assert.equal(short.status, 400);
    assert.equal((await call(searchRoute, { search: "?q=abc" })).status, 401);
  } finally {
    await data.cleanup();
  }
});

test("app live and log streams lose access when the same session selects another workspace", async () => {
  const data = new TestData();
  try {
    const reader = await signedInWithRole(data, [P.TENANCY_READ, P.SPEND_READ], roleIds);
    const session = await db.orm.public.Session.where({ userId: reader.user.id, kind: "app" }).firstOrThrow();
    const acme = await data.org();
    const globex = await data.org();
    const select = async (orgId: string | null) => {
      const result = await call(workspacePut, { method: "PUT", token: reader.token, body: { orgId } });
      assert.equal(result.status, 200);
    };
    const platform = appLiveSessionAccess(null);
    const first = appLiveSessionAccess(acme.id);
    const second = appLiveSessionAccess(globex.id);
    assert.ok(await platform(session.id, Date.now()));
    await select(acme.id);
    assert.equal(await platform(session.id, Date.now()), null);
    assert.equal((await first(session.id, Date.now()))?.viewer.scope.orgId, acme.id);
    await select(globex.id);
    assert.equal(await first(session.id, Date.now()), null);
    assert.equal((await second(session.id, Date.now()))?.viewer.scope.orgId, globex.id);
    await select(null);
    assert.equal(await second(session.id, Date.now()), null);
    assert.ok(await platform(session.id, Date.now()));
  } finally {
    await data.cleanup();
  }
});

test("the live streams on the mount refuse first, open as event streams, and stop for sessions that end or need the re-check", async () => {
  const restore = await preserveSetting("enterprise");
  const data = new TestData();
  try {
    assert.equal((await call(liveRoute, {})).status, 401);
    assert.equal((await call(logsLiveRoute, {})).status, 401);
    const reader = await signedInWithRole(data, [P.SPEND_READ, P.SETTINGS_READ], roleIds);
    const plain = await signedInWithRole(data, [], roleIds);
    assert.deepEqual(
      [(await call(logsLiveRoute, { token: plain.token })).status, (await call(logsLiveRoute, { token: plain.token })).code],
      [403, "FORBIDDEN"],
    );

    const controller = new AbortController();
    const res = await liveRoute(
      new Request("http://hub.local/api/app/v1/live?topics=usage", {
        headers: { authorization: `Bearer ${reader.token}` },
        signal: controller.signal,
      }),
      { params: Promise.resolve({}) },
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /^text\/event-stream/);
    const stream = res.body!.getReader();
    let text = "";
    for (let read = 0; read < 6 && !/event: access/.test(text); read += 1) {
      const chunk = await stream.read();
      if (chunk.done) break;
      text += new TextDecoder().decode(chunk.value);
    }
    controller.abort();
    await stream.cancel().catch(() => {});
    assert.match(text, /event: access\ndata: \{"key":"[^"]+"\}\n\n/);

    const session = await db.orm.public.Session.where({ userId: reader.user.id, kind: "app" }).firstOrThrow();
    const check = appLiveSessionAccess(null);
    const live = await check(session.id, Date.now());
    assert.ok(live?.viewer.permissions.includes(P.SPEND_READ));

    await patchEnterprise({ mobile_app: normalizeMobileApp({ ...(await getEnterprise()).mobile_app, allowed_role_ids: [] }) });
    assert.equal(await check(session.id, Date.now()), null, "a role the app no longer allows ends the stream");
    await patchEnterprise({ mobile_app: normalizeMobileApp({ ...(await getEnterprise()).mobile_app, allowed_role_ids: null }) });

    await db.orm.public.Session.where({ id: session.id }).update({ secondFactor: "SSO" });
    await db.orm.public.SsoSession.create({
      sessionId: session.id,
      issuer: "https://idp.example.test",
      subject: uniqueName("sub"),
      validatedAt: new Date(Date.now() - 2 * 86_400_000),
    });
    assert.equal(await check(session.id, Date.now()), null, "a due re-check ends the stream");

    const web = await db.orm.public.Session.create({
      tokenHash: uniqueName("web"),
      userId: reader.user.id,
      secondFactor: "TOTP",
      expiresAt: new Date(Date.now() + 3600_000),
    });
    assert.equal(await check(web.id, Date.now()), null, "a cookie session never feeds the app stream");
    await db.orm.public.Session.where({ id: session.id }).deleteAndCount();
    assert.equal(await check(session.id, Date.now()), null, "a revoked session ends the stream");
  } finally {
    await data.cleanup();
    await restore();
  }
});
