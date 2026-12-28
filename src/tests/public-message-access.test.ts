import assert from "node:assert/strict";
import { test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator, NextIntlClientProvider } from "next-intl";
import { sectionMessages, shellMessages } from "@/app/(app)/_components/console-messages";
import ManagementKeysCard from "@/app/(app)/account/_components/management-keys-card";
import { loadLocaleMessages, type MessageSelection } from "@/i18n/messages";
import { consentMessages, PUBLIC_MESSAGES } from "@/i18n/public-messages";

for (const locale of ["en", "de"]) {
  async function translator(selection: MessageSelection) {
    return createTranslator({ locale, messages: await loadLocaleMessages(locale, selection) });
  }

  async function checkErrors(selection: MessageSelection, key: "Error.code" | "Security.errors.code", allowed: string[], denied: string[]) {
    const t = await translator(selection);
    const fallback = t(key, { code: "unknown" });
    for (const code of allowed) assert.notEqual(t(key, { code }), fallback, code);
    for (const code of denied) assert.equal(t(key, { code }), fallback, code);
  }

  test(`public provider links only receive public sign-in controls and errors in ${locale}`, async () => {
    const t = await translator(PUBLIC_MESSAGES.subAdd);
    for (const key of ["title", "account", "plan", "start", "codeHint", "pasteHint", "finish", "copy"]) assert(t.has(`Providers.signIn.${key}`));
    for (const key of ["signIn.importHint", "signIn.importFile", "signIn.hint", "pool", "poolHint"]) assert(!t.has(`Providers.${key}`));
    await checkErrors(
      PUBLIC_MESSAGES.subAdd,
      "Error.code",
      [
        "SIGN_IN_FAILED",
        "SIGN_IN_EXPIRED",
        "SIGN_IN_DENIED",
        "ANTIGRAVITY_NO_PROJECT",
        "SUB_ADD_UNAVAILABLE",
        "SUB_ADD_LOGIN_INVALID",
        "SUB_ADD_LOGIN_UNVERIFIED",
        "RATE_LIMITED",
        "NOT_FOUND",
        "VALIDATION",
      ],
      ["AUTH_FILE_INVALID", "AUTH_FILE_EXPIRED", "INTERNAL_SIGN_IN", "SIGN_IN_OTHER_ACCOUNT", "ANTIGRAVITY_NOT_CONFIGURED", "PLATFORM_ONLY"],
    );
    await checkErrors(
      sectionMessages("/providers", ["providers:read", "providers:manage"]),
      "Error.code",
      ["AUTH_FILE_INVALID", "ANTIGRAVITY_NO_PROJECT", "TEMPLATE_NOT_FOUND"],
      [],
    );
  });

  test(`consent separates denial, empty system access and grantable permissions in ${locale}`, async () => {
    const denied = await translator(consentMessages(null));
    for (const key of ["OAuth.error.reason", "OAuth.consent.noPermission", "OAuth.consent.deny", "OAuth.consent.returning"])
      assert(denied.has(key));
    for (const key of ["OAuth.apps", "OAuth.consent.allow", "OAuth.consent.systemHint", "Mcp", "Roles"]) assert(!denied.has(key));
    await checkErrors(consentMessages(null), "Error.code", ["OAUTH_REQUEST_EXPIRED"], ["OAUTH_GRANT_NOT_FOUND", "OAUTH_PERMISSION_REQUIRED"]);
    const empty = await translator(consentMessages([]));
    assert(empty.has("Mcp.system.noChoicesTitle"));
    assert(empty.has("Mcp.access.level"));
    assert(!empty.has("Mcp.system.areaHint"));
    const limited = await translator(consentMessages(["keys:read"]));
    for (const key of ["OAuth.consent.allow", "Mcp.system.areaHint", "Mcp.system.unlocks.keysRead", "Roles.permissions.keysRead.label"]) {
      assert(limited.has(key));
    }
    for (const key of ["OAuth.apps", "Mcp.system.unlocks.usersManage", "Roles.permissions.usersManage"]) assert(!limited.has(key));
  });

  test(`accounts without grantable permissions can revoke existing keys without creation messages in ${locale}`, async () => {
    const restricted = sectionMessages("/account", ["chat:use"]);
    const t = await translator(restricted);
    for (const key of ["create", "createHint", "permissions", "secretTitle", "secretHint"]) assert(!t.has(`Account.managementKeys.${key}`));
    await checkErrors(restricted, "Security.errors.code", ["CURRENT_SESSION"], ["KEY_LIMIT", "INVALID_SCOPE", "ROLE_PROTECTED"]);
    const messages = await loadLocaleMessages(locale, {
      ...shellMessages(["chat:use"], { scope: { kind: "platform" }, canSwitch: false }),
      ...restricted,
    });
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale,
        messages,
        timeZone: "UTC",
        now: new Date(0),
        onError(error) {
          throw error;
        },
        children: createElement(ManagementKeysCard, {
          payload: {
            grantable: [],
            keys: [
              {
                id: "key",
                name: "Automation",
                prefix: "sample",
                permissions: ["keys:read"],
                createdAt: new Date(0).toISOString(),
                expiresAt: null,
                lastUsedAt: null,
              },
            ],
          },
          onChange: () => {},
        }),
      }),
    );
    assert(html.includes(t("Account.managementKeys.revokeLabel", { name: "Automation" })));
    const allowed = sectionMessages("/account", ["keys:read", "chat:use"]);
    const creator = await translator(allowed);
    assert(creator.has("Account.managementKeys.secretHint"));
    assert(creator.has("Roles.permissions.keysRead.label"));
    assert(!creator.has("Roles.permissions.chatUse"));
    await checkErrors(allowed, "Security.errors.code", ["INVALID_SCOPE", "KEY_LIMIT"], ["ROLE_PROTECTED"]);
  });

  test(`preset, knowledge and emergency errors follow their individual permissions in ${locale}`, async () => {
    await checkErrors(sectionMessages("/keys", ["keys:read"]), "Error.code", [], ["TEMPLATE_NOT_FOUND"]);
    await checkErrors(sectionMessages("/keys", ["keys:read", "keys:manage"]), "Error.code", ["TEMPLATE_NOT_FOUND"], ["TEMPLATE_IN_USE"]);
    await checkErrors(
      sectionMessages("/companies", ["tenancy:read", "tenancy:manage", "keys:read", "keys:manage"]),
      "Error.code",
      ["TEMPLATE_NOT_FOUND"],
      ["TEMPLATE_IN_USE"],
    );
    await checkErrors(sectionMessages("/models", ["models:read", "models:manage"]), "Error.code", ["TEMPLATE_NOT_FOUND", "TEMPLATE_IN_USE"], []);
    await checkErrors(sectionMessages("/knowledge", ["knowledge:read"]), "Error.code", ["KNOWLEDGE_DISABLED"], ["FOLDER_EXISTS"]);
    await checkErrors(
      sectionMessages("/knowledge", ["knowledge:read", "knowledge:manage"]),
      "Error.code",
      ["KNOWLEDGE_DISABLED", "FOLDER_EXISTS"],
      [],
    );
    await checkErrors(
      sectionMessages("/users", ["users:read", "users:manage"]),
      "Security.errors.code",
      ["INVALID_SCOPE"],
      ["EMERGENCY_ACCESS_LIMIT"],
    );
    await checkErrors(
      sectionMessages("/users", ["users:read", "users:security"]),
      "Security.errors.code",
      ["EMERGENCY_ACCESS_LIMIT"],
      ["INVALID_SCOPE"],
    );
  });
}
