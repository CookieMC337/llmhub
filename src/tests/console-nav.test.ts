import { recordedDb } from "./support/recorded-db";
import { setRequest } from "./support/next-headers-stub";
import { redirectOf, sessionRow, signedIn } from "./support/console-session";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "bun:test";
import { fileURLToPath } from "node:url";
import { canOpen, canSee, homePath, NAV, navItemFor, platformOnlyPath, visibleNav } from "@/app/(app)/_components/nav-data";
import { WORKSPACE_COOKIE } from "@/lib/auth/workspace-cookie";
import { permissions, PERMISSIONS } from "@/lib/auth/permissions";
import type { Permission } from "@/types/auth";
import type { ScopeKind } from "@/types/console";

const root = fileURLToPath(new URL("../..", import.meta.url));
const COMPANY_ID = "orgacme0001";

function messages(locale: string) {
  return JSON.parse(readFileSync(path.join(root, "lang", locale, "Sidebar.json"), "utf8"));
}

function lookup(tree: Record<string, unknown>, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);
}

function hrefs(scope: ScopeKind, granted: readonly Permission[] = permissions) {
  return visibleNav(granted, scope).flatMap((section) => section.items.map((item) => item.href));
}

test("the console lands on the first NAV item the user may open", () => {
  assert.equal(homePath(permissions), "/overview");
  assert.equal(homePath([PERMISSIONS.KEYS_READ]), "/overview");
  assert.equal(homePath([PERMISSIONS.SPEND_READ]), "/overview");
  assert.equal(homePath([PERMISSIONS.PROVIDERS_READ]), "/overview");
  assert.equal(homePath([PERMISSIONS.PLAYGROUND_USE]), "/developer");
  assert.equal(homePath([PERMISSIONS.ROLES_MANAGE]), "/users");
  assert.equal(homePath([PERMISSIONS.PRICING_READ]), "/usage");
  assert.equal(homePath([PERMISSIONS.CHAT_USE]), "/chat");
  assert.equal(homePath([PERMISSIONS.CHAT_USE, PERMISSIONS.PLAYGROUND_USE]), "/chat");
  assert.equal(homePath([PERMISSIONS.CHAT_USE, PERMISSIONS.KEYS_READ]), "/overview");
  assert.equal(homePath([]), "/account");
});

test("the company scope lands on the first company page and never on a platform page", () => {
  assert.equal(homePath(permissions, "company"), "/overview");
  assert.equal(homePath([PERMISSIONS.PROVIDERS_READ, PERMISSIONS.SPEND_READ]), "/overview");
  assert.equal(homePath([PERMISSIONS.PROVIDERS_READ, PERMISSIONS.SPEND_READ], "company"), "/overview");
  assert.equal(homePath([PERMISSIONS.PROVIDERS_READ], "company"), "/account");
  assert.equal(homePath([PERMISSIONS.PRICING_READ], "company"), "/usage");
  assert.equal(homePath([PERMISSIONS.ROLES_MANAGE], "company"), "/account");
  assert.equal(homePath([PERMISSIONS.SETTINGS_READ], "company"), "/guardrails");
  assert.equal(homePath([PERMISSIONS.CHAT_USE], "company"), "/chat");
  assert.equal(homePath([PERMISSIONS.CHAT_USE, PERMISSIONS.KEYS_READ], "company"), "/overview");
});

test("platform and company scopes show their own navigation", () => {
  assert.deepEqual(hrefs("platform"), [
    "/overview",
    "/chat",
    "/companies",
    "/keys",
    "/users",
    "/providers",
    "/models",
    "/guardrails",
    "/knowledge",
    "/mcp",
    "/usage",
    "/logs",
    "/settings",
    "/developer",
  ]);
  assert.deepEqual(hrefs("company"), [
    "/overview",
    "/chat",
    "/companies",
    "/keys",
    "/guardrails",
    "/knowledge",
    "/mcp",
    "/usage",
    "/logs",
    "/developer",
  ]);
  const platformSections = visibleNav(permissions, "platform").map((section) => section.id);
  const companySections = visibleNav(permissions, "company").map((section) => section.id);
  assert.deepEqual(platformSections, ["home", "organization", "gateway", "policies", "insights", "system"]);
  assert.deepEqual(companySections, ["home", "organization", "policies", "insights", "system"]);
  const sectionHrefs = (scope: ScopeKind, id: string) =>
    visibleNav(permissions, scope)
      .find((section) => section.id === id)
      ?.items.map((item) => item.href);
  assert.deepEqual(sectionHrefs("platform", "organization"), ["/companies", "/keys", "/users"]);
  assert.deepEqual(sectionHrefs("company", "organization"), ["/companies", "/keys"]);
  assert.deepEqual(sectionHrefs("platform", "gateway"), ["/providers", "/models"]);
  const pinned = (scope: ScopeKind) =>
    visibleNav(permissions, scope)
      .filter((section) => section.pinned)
      .flatMap((section) => section.items.map((item) => item.href));
  assert.deepEqual(pinned("platform"), ["/settings", "/developer"]);
  assert.deepEqual(pinned("company"), ["/developer"]);
  assert.equal(navItemFor("/companies", "platform")?.labelKey, "items.companies");
  assert.equal(navItemFor("/companies/x", "company")?.labelKey, "items.company");
  assert.equal(navItemFor("/settings", "company"), undefined);
});

test("canSee checks the scope before the permission", () => {
  const items = NAV.flatMap((section) => section.items);
  const providers = items.find((item) => item.href === "/providers")!;
  const company = items.find((item) => item.href === "/companies" && item.scope === "company")!;
  const usage = items.find((item) => item.href === "/usage")!;
  assert.equal(canSee(permissions, providers), true);
  assert.equal(canSee(permissions, providers, "company"), false);
  assert.equal(canSee(permissions, company, "platform"), false);
  assert.equal(canSee(permissions, company, "company"), true);
  assert.equal(canSee(permissions, usage, "company"), true);
  assert.equal(canSee([], usage, "company"), false);
});

test("a page opens exactly when its navigation entry is visible", () => {
  assert.equal(canOpen([PERMISSIONS.USERS_READ], "/users", "platform"), true);
  assert.equal(canOpen([PERMISSIONS.ROLES_MANAGE], "/users", "platform"), true);
  assert.equal(canOpen([PERMISSIONS.USERS_MANAGE, PERMISSIONS.USERS_SECURITY], "/users", "platform"), false);
  assert.equal(canOpen(permissions, "/users", "company"), false);
  assert.equal(canOpen([PERMISSIONS.TENANCY_READ], "/companies/x", "company"), true);
  assert.equal(canOpen([PERMISSIONS.MODELS_READ], "/keys", "platform"), false);
  assert.equal(canOpen([PERMISSIONS.MODELS_READ], "/models", "platform"), true);
  assert.equal(canOpen([PERMISSIONS.MODELS_READ], "/keys", "company"), false);
  assert.equal(canOpen([PERMISSIONS.KEYS_READ], "/keys", "company"), true);
  assert.equal(canOpen(permissions, "/account", "platform"), false);
  assert.equal(canOpen([PERMISSIONS.PROVIDERS_READ], "/overview", "platform"), true);
  assert.equal(canOpen([PERMISSIONS.PROVIDERS_READ], "/overview", "company"), false);
  assert.equal(canOpen([PERMISSIONS.KEYS_READ], "/overview", "company"), true);
  assert.equal(canOpen([PERMISSIONS.CHAT_USE], "/chat", "platform"), true);
  assert.equal(canOpen([PERMISSIONS.CHAT_USE], "/chat", "company"), true);
  assert.equal(canOpen([PERMISSIONS.PLAYGROUND_USE], "/chat", "platform"), false);
  for (const scope of ["platform", "company"] as const) {
    for (const granted of [[], [PERMISSIONS.KEYS_READ], [PERMISSIONS.SPEND_READ], [...permissions]]) {
      for (const href of hrefs(scope, granted)) assert.equal(canOpen(granted, href, scope), true, `${scope} ${href}`);
    }
  }
});

test("the console users page sends callers without users:read or roles:manage back to the console home", async () => {
  const { default: UsersLayout } = await import("@/app/(app)/users/layout");
  for (const [granted, opens] of [
    [[], false],
    [[PERMISSIONS.KEYS_READ, PERMISSIONS.USERS_MANAGE], false],
    [[PERMISSIONS.USERS_READ], true],
    [[PERMISSIONS.ROLES_MANAGE], true],
  ] as const) {
    await signedIn();
    recordedDb.reset({ Session: { first: () => sessionRow([...granted]) } });
    const render = () => UsersLayout({ children: "page" });
    if (opens) assert.equal((await render()).props.children, "page", granted.join(","));
    else assert.equal(await redirectOf(render), "/", granted.join(","));
  }
});

test("platform-only paths are exactly the pages without a company entry", () => {
  for (const href of ["/settings", "/users", "/providers", "/models", "/providers/health", "/settings/x"]) {
    assert.equal(platformOnlyPath(href), true, href);
  }
  for (const href of [
    "/overview",
    "/chat",
    "/companies",
    "/keys",
    "/guardrails",
    "/knowledge",
    "/mcp",
    "/usage",
    "/logs",
    "/developer",
    "/account",
    "/modelsx",
  ]) {
    assert.equal(platformOnlyPath(href), false, href);
  }
  const companyHrefs = new Set(hrefs("company"));
  for (const href of hrefs("platform")) assert.equal(platformOnlyPath(href), !companyHrefs.has(href), href);
});

test("the root path sends signed-in users to their console home and others to sign-in", async () => {
  const { default: ConsoleHome } = await import("@/app/(app)/page");
  setRequest();
  recordedDb.reset();
  assert.equal(await redirectOf(ConsoleHome), "/account/login");
  assert.deepEqual(recordedDb.calls, []);
  await signedIn();
  for (const [granted, home] of [
    [[PERMISSIONS.KEYS_READ], "/overview"],
    [[PERMISSIONS.SPEND_READ], "/overview"],
    [[PERMISSIONS.PLAYGROUND_USE], "/developer"],
    [[PERMISSIONS.CHAT_USE], "/chat"],
    [[], "/account"],
  ] as const) {
    recordedDb.handlers = { Session: { first: () => sessionRow([...granted]) } };
    assert.equal(await redirectOf(ConsoleHome), home);
  }
});

test("the root path sends the owner in a company view and company users to the company home", async () => {
  const { default: ConsoleHome } = await import("@/app/(app)/page");
  await signedIn({ [WORKSPACE_COOKIE]: COMPANY_ID });
  recordedDb.reset({
    Session: { first: () => sessionRow([], { isOwner: true }) },
    Organization: { first: () => ({ id: COMPANY_ID }) },
  });
  assert.equal(await redirectOf(ConsoleHome), "/overview");
  await signedIn();
  recordedDb.reset({
    Session: { first: () => sessionRow([PERMISSIONS.PROVIDERS_READ, PERMISSIONS.SPEND_READ], { orgId: COMPANY_ID }) },
  });
  assert.equal(await redirectOf(ConsoleHome), "/overview");
  recordedDb.reset({
    Session: { first: () => sessionRow([PERMISSIONS.PROVIDERS_READ], { orgId: COMPANY_ID }) },
  });
  assert.equal(await redirectOf(ConsoleHome), "/account");
});

test("platform-only pages send the company scope back to the console home", async () => {
  const layouts = [
    { route: "settings", render: (await import("@/app/(app)/settings/layout")).default },
    { route: "users", render: (await import("@/app/(app)/users/layout")).default },
    { route: "models", render: (await import("@/app/(app)/models/layout")).default },
    { route: "providers", render: (await import("@/app/(app)/providers/layout")).default },
  ];
  for (const { route, render } of layouts) {
    await signedIn({ [WORKSPACE_COOKIE]: COMPANY_ID });
    recordedDb.reset({
      Session: { first: () => sessionRow([], { isOwner: true }) },
      Organization: { first: () => ({ id: COMPANY_ID }) },
    });
    assert.equal(await redirectOf(() => render({ children: "page" })), "/", route);

    await signedIn();
    recordedDb.reset({ Session: { first: () => sessionRow([PERMISSIONS.KEYS_READ], { orgId: COMPANY_ID }) } });
    assert.equal(await redirectOf(() => render({ children: "page" })), "/", route);

    await signedIn({ [WORKSPACE_COOKIE]: COMPANY_ID });
    recordedDb.reset({
      Session: { first: () => sessionRow([], { isOwner: true }) },
      Organization: { first: () => null },
    });
    assert.equal((await render({ children: "page" })).props.children, "page", route);
  }
});

test("retired console paths redirect to the tab that replaced them", async () => {
  const { default: config } = await import("../../next.config");
  const redirects = (await config.redirects?.()) ?? [];
  const target = new Map(redirects.map((rule) => [rule.source, rule.destination]));
  for (const source of ["/budgets", "/organizations", "/projects", "/structure", "/teams"]) {
    assert.equal(target.get(source), "/companies", source);
  }
  assert.equal(target.get("/subscriptions"), "/providers?tab=subscriptions");
  assert.equal(target.get("/provider-health"), "/providers?tab=health");
  assert.equal(target.get("/model-catalog"), "/models");
  assert.equal(target.get("/model-templates"), "/models?tab=presets");
  const movedTab = redirects.find((rule) => rule.source === "/keys");
  assert.equal(movedTab?.destination, "/models?tab=presets");
  assert.deepEqual(movedTab?.has, [{ type: "query", key: "tab", value: "templates" }]);
  const providerTab = (tab: string) =>
    redirects.find(
      (rule) => rule.source === "/providers" && rule.has?.some((item) => item.type === "query" && item.key === "tab" && item.value === tab),
    )?.destination;
  assert.equal(providerTab("usage"), "/providers?tab=subscriptions");
  assert.equal(providerTab("links"), "/providers?tab=subscriptions&links=open");
  assert.equal(target.get("/roles"), "/users?tab=roles");
  assert.equal(target.get("/markups"), "/usage?tab=markups");
  assert.equal(target.get("/logging"), "/settings?tab=logging");
  assert.equal(target.get("/playground"), "/developer?tab=playground");
  assert.equal(target.get("/api-ref"), "/developer?tab=api");
  assert.equal(target.get("/integrations"), "/mcp");
  for (const rule of redirects) {
    assert.equal(rule.permanent, false, rule.source);
    if (rule.has) continue;
    assert.equal(existsSync(path.join(root, "src/app/(app)", rule.source, "page.tsx")), false, rule.source);
  }
  assert.equal(
    redirects.some((rule) => rule.source === "/"),
    false,
  );
});

test("the sidebar brand links to the scope-aware console home", () => {
  const sidebar = readFileSync(path.join(root, "src/app/(app)/_components/sidebar.tsx"), "utf8");
  assert.match(sidebar, /href=\{homePath\(permissions, kind\)\}/);
});

test("every NAV entry has a page and labels in both locales", () => {
  for (const scope of ["platform", "company"] as const) {
    const list = NAV.flatMap((section) => section.items.filter((item) => item.scope === scope || item.scope === "both"));
    const scoped = list.map((item) => item.href);
    assert.equal(new Set(scoped).size, scoped.length, scope);
  }
  for (const item of NAV.flatMap((section) => section.items)) {
    assert.equal(existsSync(path.join(root, "src/app/(app)", item.href, "page.tsx")), true, item.href);
  }
  for (const locale of ["en", "de"]) {
    const tree = messages(locale);
    for (const section of NAV) {
      assert.equal(typeof lookup(tree, section.labelKey), "string", `${locale} ${section.labelKey}`);
      for (const item of section.items) {
        assert.equal(typeof lookup(tree, item.labelKey), "string", `${locale} ${item.labelKey}`);
      }
    }
    const sectionLabels = NAV.map((section) => lookup(tree, section.labelKey));
    const itemLabels = NAV.flatMap((section) => section.items.map((item) => lookup(tree, item.labelKey)));
    for (const label of itemLabels) assert.equal(sectionLabels.includes(label), false, `${locale} ${label}`);
  }
});

test("the console keeps a short navigation in each scope", () => {
  for (const scope of ["platform", "company"] as const) {
    assert.ok(hrefs(scope).length <= 14, scope);
  }
  for (const section of NAV.filter((section) => !section.untitled)) assert.ok(section.items.length >= 2, section.id);
  for (const scope of ["platform", "company"] as const) {
    const home = visibleNav(permissions, scope)[0];
    assert.equal(home?.untitled, true, scope);
    assert.deepEqual(
      home?.items.map((item) => item.href),
      ["/overview", "/chat"],
      scope,
    );
  }
});

test("console copy no longer calls a scope a workspace", () => {
  for (const locale of ["en", "de"]) {
    const text = readFileSync(path.join(root, "lang", locale, "Sidebar.json"), "utf8");
    assert.doesNotMatch(text, /workspace|arbeitsbereich/i, locale);
  }
});
