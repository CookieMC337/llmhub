import assert from "node:assert/strict";
import { test } from "bun:test";
import { createTranslator } from "next-intl";
import { sectionMessages, type ConsoleSection } from "@/app/(app)/_components/console-messages";
import { loadLocaleMessages } from "@/i18n/messages";
import type { Permission } from "@/types/auth";

async function checkControls(section: ConsoleSection, granted: Permission[], included: string[], excluded: string[]) {
  for (const locale of ["en", "de"]) {
    const messages = await loadLocaleMessages(locale, sectionMessages(section, granted));
    const t = createTranslator({ locale, messages });
    const context = `${locale} ${section} (${granted.join(", ")})`;
    for (const key of included) assert(t.has(key), `${context} is missing ${key}`);
    for (const key of excluded) assert(!t.has(key), `${context} includes ${key}`);
  }
}

test("user security actions do not grant password management", async () => {
  const password = ["Users.fields.password", "Users.requireChange", "Users.setPasswordTitle"];
  const security = ["Users.resetTwoFactor", "Users.revokeSessions"];
  await checkControls("/users", ["users:read", "users:security"], security, password);
  await checkControls("/users", ["users:read", "users:manage"], password, security);
});

test("report actions require both spend visibility and budget management", async () => {
  const view = ["Companies.reports.title", "Companies.reports.schedule", "Companies.reports.next", "Companies.reports.covers"];
  const actions = ["Companies.reports.add", "Companies.reports.sendNow", "Companies.reports.dialog.title", "Companies.reports.deleteTitle"];
  await checkControls("/companies", ["tenancy:read", "budgets:manage"], [], [...view, ...actions]);
  await checkControls("/companies", ["tenancy:read", "spend:read-all"], view, actions);
  await checkControls("/companies", ["tenancy:read", "spend:read-all", "budgets:manage"], [...view, ...actions], []);
});

test("bulk model actions need the models permission and the disconnect dialog only its own texts", async () => {
  const actions = ["ModelBulk.select.all", "ModelBulk.confirm.title", "ModelBulk.references.presets", "ModelBulk.result.failedTitle"];
  await checkControls("/models", ["models:read"], ["ModelBulk.filter.option"], actions);
  await checkControls("/models", ["models:read", "models:manage"], ["ModelBulk.filter.option", ...actions], ["ModelBulk.provider"]);
  await checkControls("/providers", ["providers:read"], [], ["ModelBulk"]);
  await checkControls("/providers", ["providers:read", "providers:manage"], ["ModelBulk.provider.delete"], ["ModelBulk.select"]);
});

test("MCP connection and installation screens keep shared labels without the server editor", async () => {
  const view = ["Mcp.form.authName", "Mcp.form.testOk", "Mcp.form.credentialModeOption", "Mcp.server.connection.readOnly", "Mcp.form.tools"];
  const editor = [
    "Mcp.form.title",
    "Mcp.form.toggleTool",
    "Mcp.card.deleteTitle",
    "Mcp.server.authDialog.title",
    "Mcp.server.step.enable",
    "Mcp.verify.run",
    "Mcp.connection.title",
  ];
  const install = ["Mcp.install.enabled", "Mcp.server.companyDialog.title", "Mcp.server.step.companySetup"];
  await checkControls("/mcp", ["mcp:connect"], view, [...editor, ...install]);
  await checkControls("/mcp", ["mcp:read"], view, [...editor, ...install]);
  await checkControls("/mcp", ["mcp:read", "mcp:install"], [...view, ...install], editor);
  await checkControls("/mcp", ["mcp:read", "mcp:manage"], [...view, ...install, ...editor], []);
});

test("guardrail policy editing and activity have independent grants", async () => {
  const view = ["Guardrails.rules.summary", "Guardrails.overrides.changes", "Guardrails.test.example", "Guardrails.injection.check"];
  const edit = ["Guardrails.dialog.title", "Guardrails.rules.removeConfirm", "Guardrails.pii.dialogTitle", "Common.modelTest"];
  const activity = ["Guardrails.activity.statHits", "Guardrails.activity.viewLogs"];
  await checkControls("/guardrails", ["settings:read"], view, [...edit, ...activity]);
  await checkControls("/guardrails", ["settings:read", "spend:read"], [...view, ...activity], edit);
  await checkControls("/guardrails", ["settings:read", "settings:manage"], [...view, ...edit], activity);
});

test("log metadata remains visible when request content or replay is unavailable", async () => {
  const view = ["Logs.detail.noPermission", "Logs.detail.contentMissing", "Logs.detail.placeholder", "Logs.detail.export", "Logs.detail.agent"];
  const content = [
    "Logs.chat.systemPrompt",
    "Logs.detail.requestJson",
    "Logs.detail.responseJson",
    "Logs.detail.attachmentDownload",
    "Markdown",
  ];
  const replay = ["Logs.detail.replay", "Logs.detail.replayTitle", "Logs.detail.replayModel"];
  await checkControls("/logs", ["spend:read", "playground:use"], view, [...content, ...replay]);
  await checkControls("/logs", ["spend:read", "logs:content"], [...view, ...content], replay);
  await checkControls("/logs", ["spend:read", "logs:content", "playground:use"], [...view, ...content, ...replay], []);
});

test("provider management and per-key spend visibility have independent grants", async () => {
  const view = [
    "ProviderHealth.ready",
    "Subscriptions.group.title",
    "Subscriptions.resets.option.blocker",
    "Subscriptions.subAdd.slotsValue",
    "Subscriptions.kickoff.diagnostics.reason",
    "HubConnect.links.stateHint",
    "HubConnect.shares.budgetMeter.left",
  ];
  const manage = [
    "ProviderHealth.reset.label",
    "Subscriptions.group.createLink",
    "Subscriptions.subAdd.stepUpDescription",
    "Subscriptions.subAdd.deleteTitle",
    "Subscriptions.resets.confirmTitle",
    "Subscriptions.resets.flow.confirm",
    "Subscriptions.resets.auto.title",
    "Subscriptions.kickoff.diagnostics.test",
    "HubConnect.links.disconnectTitle",
    "HubConnect.shares.renewTitle",
    "HubConnect.shares.deleteDescription",
  ];
  const usage = ["Subscriptions.keyUsage.barLabel", "Subscriptions.details.keyUsage", "Subscriptions.details.keyUsageHint"];
  await checkControls("/providers", ["providers:read"], view, [...manage, ...usage]);
  await checkControls("/providers", ["providers:read", "spend:read-all"], [...view, ...usage], manage);
  await checkControls("/providers", ["providers:read", "providers:manage"], [...view, ...manage], usage);
  await checkControls("/providers", ["providers:read", "providers:manage", "spend:read-all"], [...view, ...manage, ...usage], []);
});
