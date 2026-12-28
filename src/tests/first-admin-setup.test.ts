import { recordedDb, type DbCall } from "./support/recorded-db";
import { matchesWhere } from "./support/db-match";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "bun:test";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { digest } from "@/lib/crypto";
import { env } from "@/lib/env";
import { roleTemplateKeys, roleTemplates } from "@/lib/auth/permissions";

const root = fileURLToPath(new URL("../..", import.meta.url));
const file = (relative: string) => readFile(path.join(root, relative), "utf8");

const counted = (rows: number) => (call: DbCall) => Object.fromEntries(Object.keys(call.data as object).map((key) => [key, rows]));
const emptyUserTable = { User: { aggregate: counted(0) } };

test("the setup page redirects home once any user exists", async () => {
  const { default: SetupLayout } = await import("@/app/internal-api/setup/layout");
  recordedDb.reset({ User: { aggregate: counted(1) } });
  await assert.rejects(SetupLayout({ children: "form" }), (err: unknown) => {
    const digestValue = (err as { digest?: string }).digest ?? "";
    assert.match(digestValue, /^NEXT_REDIRECT;/);
    assert.equal(digestValue.split(";")[2], "/");
    return true;
  });
  recordedDb.reset(emptyUserTable);
  const form = await SetupLayout({ children: "form" });
  assert.equal(form.props.children, "form");
  assert.deepEqual(form.props.selection, { Setup: true });
});

test("the setup page is never indexed", async () => {
  const { metadata } = await import("@/app/internal-api/setup/layout");
  assert.deepEqual(metadata.robots, { index: false, follow: false });
});

test("public registration cannot create the first user", async () => {
  const { POST } = await import("@/app/internal-api/account/register/route");
  recordedDb.reset({
    ...emptyUserTable,
    Setting: { first: () => ({ key: "enterprise", value: '{"registration_enabled":true}' }) },
    LoginAttempt: { create: () => ({ id: "attempt-1" }), aggregate: counted(1) },
  });
  const res = await POST(
    new NextRequest(`${new URL(env.NEXT_PUBLIC_APP_URL).origin}/internal-api/account/register`, {
      method: "POST",
      headers: { origin: new URL(env.NEXT_PUBLIC_APP_URL).origin, "content-type": "application/json" },
      body: JSON.stringify({ username: "first", email: "first@example.test", password: "Sturdy-pass-8146q" }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).code, "SETUP_REQUIRED");
  assert.deepEqual(recordedDb.called("User", "create"), []);
  assert.deepEqual(JSON.parse(JSON.stringify(recordedDb.called("LoginAttempt", "deleteAndCount")[0].where)), [
    { field: "id", op: "in", args: [["attempt-1"]] },
  ]);
});

test("SSO and SCIM provisioning cannot create the first user", async () => {
  const { signInWithSso } = await import("@/lib/auth/sso-user");
  const { normalizeOidc } = await import("@/lib/settings/enterprise");
  recordedDb.reset(emptyUserTable);
  await assert.rejects(
    signInWithSso(
      {
        issuer: "https://id.example.test",
        subject: "s1",
        email: "first@example.test",
        groups: [],
        appRoles: null,
        externalIds: ["s1"],
      },
      {
        ...normalizeOidc({}),
        id: "idp-1",
        slug: "hub",
        orgId: null,
        clientSecret: "",
        secretSource: "missing",
        showOnLogin: true,
      },
      null,
    ),
    /SETUP_REQUIRED/,
  );
  assert.deepEqual(recordedDb.called("User", "create"), []);

  const { POST } = await import("@/app/scim/v2/Users/route");
  recordedDb.reset({
    ...emptyUserTable,
    Setting: {
      first: (call) => [{ key: "scim_token_hash", value: digest("scim_token") }].find((row) => matchesWhere(row, call.where)) ?? null,
    },
  });
  const res = await POST(
    new Request("http://localhost:3000/scim/v2/Users", {
      method: "POST",
      headers: { authorization: "Bearer scim_token", "content-type": "application/scim+json" },
      body: JSON.stringify({ userName: "first@example.test" }),
    }),
  );
  assert.equal(res.status, 403);
  assert.equal((await res.json()).detail, "SETUP_REQUIRED");
  assert.deepEqual(recordedDb.called("User", "create"), []);
});

test("boot seeds the role templates and settings defaults without creating users", async () => {
  const { ensureSystemCatalog } = await import("@/lib/bootstrap/system-catalog");
  recordedDb.reset();
  await ensureSystemCatalog();
  const roles = recordedDb
    .called("Role", "createAndCount")
    .flatMap((call) => call.data as { templateKey: keyof typeof roleTemplates; permissions: string[] }[]);
  assert.deepEqual(
    roles.map((role) => role.templateKey),
    [...roleTemplateKeys],
  );
  for (const role of roles) assert.deepEqual(role.permissions, [...roleTemplates[role.templateKey]]);
  assert.deepEqual(
    recordedDb.called("Setting", "createAndCount").flatMap((call) => (call.data as { key: string }[]).map((row) => row.key)),
    [
      "role_templates_seeded",
      "enterprise",
      "retention_defaults_7d_5gb",
      "knowledge_permissions_adopted",
      "mcp_access_rework_adopted",
      "mcp_instances_adopted",
      "catalog_jev_source_adopted",
      "chat_permission_adopted",
    ],
  );
  assert.deepEqual(recordedDb.called("User"), []);
});

test("boot ensures the catalog and leaves seeding to the development command", async () => {
  const [instrumentation, config, legacyConfig, pkg] = await Promise.all([
    file("src/instrumentation.ts"),
    file("prisma.config.ts"),
    file("prisma7.config.ts"),
    file("package.json"),
  ]);
  assert.match(instrumentation, /ensureSystemCatalog\(\)/);
  assert.doesNotMatch(instrumentation, /migrate/);
  assert.match(config, /dir: "prisma\/contract-migrations"/);
  assert.match(legacyConfig, /path: "prisma\/migrations"/);
  for (const source of [config, legacyConfig]) assert.doesNotMatch(source, /seed/);
  const scripts = JSON.parse(pkg).scripts;
  assert.equal(scripts["seed-dev"], "bun scripts/seed-dev.mjs");
  for (const name of ["dev", "build", "start", "db:generate", "db:migrate"]) {
    assert.doesNotMatch(scripts[name], /seed/);
  }
});

test("setup and bootstrap code does not use Prisma raw SQL", async () => {
  for (const relative of [
    "src/lib/bootstrap/first-admin.ts",
    "src/lib/bootstrap/operators.ts",
    "src/lib/bootstrap/system-catalog.ts",
    "src/lib/bootstrap/retention-defaults.ts",
    "src/app/internal-api/ready/route.ts",
  ]) {
    assert.doesNotMatch(await file(relative), /\$queryRaw|\$executeRaw|pg_advisory/, relative);
  }
});

test("the setup form is a client page built from HeroUI fields that returns home", async () => {
  const page = await file("src/app/internal-api/setup/page.tsx");
  assert.match(page, /^"use client";/);
  assert.match(page, /<TextField[\s\S]*<Input/);
  assert.match(page, /router\.replace\("\/"\)/);
  assert.doesNotMatch(page, /AccountShell|AuthCard/);
});

test("the sign-in and registration pages never send visitors to setup", async () => {
  for (const relative of ["src/app/account/login/page.tsx", "src/app/account/register/page.tsx"]) {
    assert.doesNotMatch(await file(relative), /internal-api\/setup/, relative);
  }
});

test("no message names the setup path", async () => {
  const langRoot = path.join(root, "lang");
  const files = (await readdir(langRoot, { recursive: true })).filter((name) => name.endsWith(".json"));
  assert.ok(files.length > 0);
  for (const name of files) {
    assert.doesNotMatch(await readFile(path.join(langRoot, name), "utf8"), /internal-api\/setup/, name);
  }
});
