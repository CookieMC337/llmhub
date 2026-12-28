import assert from "node:assert/strict";
import { test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider, useTranslations } from "next-intl";
import { CONSOLE_MESSAGES, sectionMessages, shellMessages, type ConsoleSection } from "@/app/(app)/_components/console-messages";
import { loadLocaleMessages, type MessageSelection } from "@/i18n/messages";
import MessageProvider from "@/i18n/message-provider";
import { consentMessages, PUBLIC_MESSAGES, ROOT_MESSAGES } from "@/i18n/public-messages";
import { permissions, roleTemplates } from "@/lib/auth/permissions";
import { CONSOLE_SECTIONS } from "@/lib/console/nav-access";
import type { Permission } from "@/types/auth";

const platform = { scope: { kind: "platform" }, canSwitch: false } as const;

test("every section has a working message policy in both locales for each role", async () => {
  const sections = Object.keys(CONSOLE_MESSAGES) as ConsoleSection[];
  assert.deepEqual(new Set(sections), new Set(["/account", ...CONSOLE_SECTIONS.map(({ href }) => href)]));
  const grants: readonly (readonly Permission[])[] = [[], ...Object.values(roleTemplates), ["roles:manage"], ["pricing:read"], ["mcp:connect"]];
  for (const locale of ["de", "en"]) {
    for (const selection of [ROOT_MESSAGES, ...Object.values(PUBLIC_MESSAGES)]) await loadLocaleMessages(locale, selection);
    for (const granted of grants) {
      await loadLocaleMessages(locale, shellMessages(granted, platform));
      await loadLocaleMessages(locale, consentMessages(granted));
      for (const section of sections) await loadLocaleMessages(locale, sectionMessages(section, granted));
    }
  }
});

test("public message payloads exclude console and administrative error branches", async () => {
  for (const selection of [ROOT_MESSAGES, ...Object.values(PUBLIC_MESSAGES)]) {
    const messages = await loadLocaleMessages("en", selection);
    for (const namespace of ["Settings", "Overview", "Account", "Sidebar", "Roles", "Users", "Knowledge", "Mcp", "Logs"]) {
      assert(!Object.hasOwn(messages, namespace));
    }
    assert.doesNotMatch(JSON.stringify(messages), /ROLE_PROTECTED|OWNER_PROTECTED|EMERGENCY_ACCESS_LIMIT|TEMPLATE_IN_USE|UPDATER_/);
  }
  const login = await loadLocaleMessages("en", PUBLIC_MESSAGES.login);
  const t = createTranslator({ locale: "en", messages: login });
  assert(t.has("Auth.login"));
  assert(!t.has("Auth.register"));
  assert.notEqual(t("Security.errors.code", { code: "INVALID_CREDENTIALS" }), t("Security.errors.code", { code: "ROLE_PROTECTED" }));
  assert.equal(t("Security.errors.code", { code: "ROLE_PROTECTED" }), t("Security.errors.code", { code: "unknown" }));
});

test("navigation follows accessible sections and both authorized workspaces for switchers", async () => {
  const company = { scope: { kind: "company", id: "org", alias: "company" }, canSwitch: false } as const;
  const selection = shellMessages(["tenancy:read", "chat:use"], company);
  const limited = createTranslator({ locale: "en", messages: await loadLocaleMessages("en", selection) });
  assert(limited.has("Sidebar.items.chat"));
  assert(limited.has("Sidebar.items.company"));
  for (const key of ["Sidebar.items.companies", "Sidebar.items.settings", "Sidebar.items.users", "Common.updater", "KnowledgeVector"]) {
    assert(!limited.has(key));
  }
  const switched = await loadLocaleMessages("en", shellMessages(permissions, { ...company, canSwitch: true }));
  const complete = createTranslator({ locale: "en", messages: switched });
  assert(complete.has("Sidebar.items.companies"));
  assert(complete.has("Sidebar.items.company"));
  assert(complete.has("Common.updater.noticeTitle"));
  const viewer = createTranslator({ locale: "en", messages: await loadLocaleMessages("en", shellMessages(roleTemplates.viewer, platform)) });
  assert(viewer.has("Common.updater.running"));
  assert(!viewer.has("Common.updater.noticeTitle"));
});

test("secondary tabs, controls and errors are filtered independently of route access", async () => {
  const allowed = async (section: ConsoleSection, granted: Permission[]) =>
    createTranslator({ locale: "de", messages: await loadLocaleMessages("de", sectionMessages(section, granted)) });
  const reader = await allowed("/users", ["users:read"]);
  assert(reader.has("Users.columns"));
  assert(!reader.has("Users.resetTwoFactor"));
  assert(!reader.has("Users.createTitle"));
  assert(!reader.has("Roles.permissions"));
  assert.equal(reader("Security.errors.code", { code: "ROLE_PROTECTED" }), reader("Security.errors.code", { code: "unknown" }));
  const admin = await allowed("/users", permissions);
  assert(admin.has("Users.resetTwoFactor"));
  assert.notEqual(admin("Security.errors.code", { code: "ROLE_PROTECTED" }), admin("Security.errors.code", { code: "unknown" }));
  assert(!(await allowed("/developer", ["keys:read"])).has("Playground"));
  assert(!(await allowed("/developer", ["playground:use"])).has("ApiRef"));
  assert(!(await allowed("/usage", ["spend:read"])).has("Markups"));
  assert(!(await allowed("/mcp", ["mcp:connect"])).has("Mcp.builder"));
  assert(!(await allowed("/keys", ["keys:read"])).has("Keys.rotateConfirm"));
  const keys = await allowed("/keys", ["keys:read"]);
  for (const key of ["Keys.accessSummary.all", "Keys.accessSummary.some", "Keys.accessSummary.more", "ModelTemplates.matchCount"]) {
    assert(keys.has(key));
  }
  assert(!(await allowed("/providers", ["providers:read"])).has("Providers.apiKey"));
  assert(!(await allowed("/providers", ["providers:read"])).has("Subscriptions.importFiles"));
  const models = await allowed("/models", ["models:read"]);
  assert(models.has("Models.openCatalog"));
  assert(models.has("ModelCatalog.groupToggle"));
  assert(!models.has("Models.formTitle"));
  assert(!models.has("ModelCatalog.assignTitle"));
  assert(!models.has("ModelTemplates.deleteConfirm"));
  const settings = await allowed("/settings", ["settings:read"]);
  assert(settings.has("Settings.signIn.dialog.platform"));
  assert(settings.has("Roles.templateName"));
  for (const label of ["token", "since", "state"]) assert(settings.has("Settings.signIn.scim." + label));
  assert(!settings.has("Settings.mobileApp.push.token"));
  assert(!settings.has("Settings.backups.destination.secretKey"));
  assert(!settings.has("Settings.signIn.delete"));
  assert(!settings.has("Settings.signIn.providerRoles"));
  assert(!settings.has("Settings.signIn.scim.issueFor"));
  assert(!settings.has("Security"));
  const manager = await allowed("/settings", ["settings:read", "settings:manage"]);
  assert(manager.has("Settings.signIn.providerRoles"));
  assert(!manager.has("Settings.signIn.scim.issueFor"));
  assert((await allowed("/settings", permissions)).has("Settings.signIn.scim.issueFor"));
  assert(!(await allowed("/knowledge", ["knowledge:read"])).has("Knowledge.access"));
  assert(!(await allowed("/knowledge", ["knowledge:read"])).has("KnowledgeVector.setup"));
  assert(!(await allowed("/usage", ["pricing:read"])).has("Markups.dialog"));
  assert(!(await allowed("/usage", ["spend:read"])).has("Usage.margin"));
  assert(!(await allowed("/logs", ["spend:read"])).has("Logs.tabs.audit"));
  assert((await allowed("/users", ["users:read", "users:security"])).has("Users.revokeSessions"));
  assert(!(await allowed("/users", ["users:read", "users:manage"])).has("Users.revokeSessions"));
  const companyLogs = await loadLocaleMessages("en", sectionMessages("/logs", ["spend:read", "spend:read-all"], false));
  assert(!createTranslator({ locale: "en", messages: companyLogs }).has("Logs.tabs.audit"));
  const dashboard = await allowed("/overview", ["keys:read"]);
  assert(dashboard.has("Overview.stats.activeKeys"));
  assert(!dashboard.has("Overview.activity"));
  assert(!dashboard.has("Overview.stats.providersOnline"));
});

test("route providers retain the parent locale, error boundary and shared labels", async () => {
  const [root, shell, route] = await Promise.all(
    [ROOT_MESSAGES, shellMessages(permissions, platform), sectionMessages("/users", permissions)].map((selection) =>
      loadLocaleMessages("de", selection),
    ),
  );
  function Probe() {
    const t = useTranslations();
    assert(t.has("Error.boundary"));
    assert(t.has("Common.updater.noticeTitle"));
    assert(t.has("Common.loading"));
    assert(t.has("Sidebar.items.users"));
    assert(t.has("Users.title"));
    return t("Users.title");
  }
  const html = renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale: "de",
      timeZone: "UTC",
      messages: root,
      children: createElement(MessageProvider, {
        messages: shell,
        children: createElement(MessageProvider, { messages: route, children: createElement(Probe) }),
      }),
    }),
  );
  assert.equal(html, createTranslator({ locale: "de", messages: route })("Users.title"));
});

test("locale fallback and namespace validation never accept arbitrary file paths", async () => {
  assert.deepEqual(await loadLocaleMessages("../de", ROOT_MESSAGES), await loadLocaleMessages("en", ROOT_MESSAGES));
  await assert.rejects(loadLocaleMessages("de", { "../secrets": true } as MessageSelection), /Unknown translation namespace/);
  await assert.rejects(loadLocaleMessages("en", { Common: ["__proto__"] }), /Unknown translation key/);
});
