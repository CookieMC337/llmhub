import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { BUDGET_SUMMARY, MCP_RULES, errorGroups, type Allowed } from "./shared";

export function companyMessages(can: Allowed): MessageSelection {
  const manages = can(PERMISSIONS.TENANCY_MANAGE);
  const readsKeys = can(PERMISSIONS.KEYS_READ);
  const createsKeys = manages && readsKeys && can(PERMISSIONS.KEYS_MANAGE);
  const policies = can(PERMISSIONS.SETTINGS_READ);
  const users = can(PERMISSIONS.USERS_READ);
  const reports = can(PERMISSIONS.SPEND_READ_ALL);
  const mcp = can(PERMISSIONS.MCP_READ);
  return {
    Common: ["pause", "blockedState"],
    Companies: [
      "title",
      "subtitle",
      "emptyTitle",
      "empty",
      "status",
      "tabs",
      "directory",
      "meter",
      "menu",
      "detail",
      "steps",
      "overview",
      "structure",
      "people",
      "labels",
      "budget",
      ...(manages ? ["createOrg", "add", "node", "pause"] : []),
      ...(readsKeys ? ["keys"] : []),
      ...(users ? ["access.users"] : []),
      ...(policies ? ["access.policies"] : []),
      ...(reports
        ? can(PERMISSIONS.BUDGETS_MANAGE)
          ? ["reports"]
          : [
              "reports.title",
              "reports.hint",
              "reports.mailDisabled",
              "reports.empty",
              "reports.schedule",
              "reports.columns",
              "reports.paused",
              "reports.language",
              "reports.covers",
              "reports.next",
              "reports.failed",
              "reports.lastSent",
              "reports.never",
            ]
        : []),
      ...(mcp ? ["integrations"] : []),
    ],
    Budgets: can(PERMISSIONS.BUDGETS_MANAGE) ? true : BUDGET_SUMMARY,
    Keys: createsKeys
      ? [
          "state",
          "toasts",
          "wizard",
          "fields",
          "dialogTitle",
          "dialogSubmit",
          "binding",
          "accessSummary",
          "access",
          "accessMode",
          "accountMode",
          "accounts",
          "endpoints",
          "windows",
          "secret",
        ]
      : readsKeys
        ? ["state"]
        : [],
    ...(createsKeys ? { ModelTemplates: ["matchCount"], Providers: ["kindShort"] } : {}),
    ...(mcp
      ? {
          Mcp: [
            ...MCP_RULES,
            "instances",
            "errors",
            "oauth",
            "install",
            "form.authName",
            "form.authNamePlaceholder",
            "protocol",
            "server.checkedAt",
          ],
        }
      : {}),
    ...(policies ? { Guardrails: ["rules.count", "sectionState", "sectionDetail", "source", "unknownTarget"] } : {}),
    Usage: ["labels"],
    Error: errorGroups(
      manages && "names",
      manages && "tenancy",
      can(PERMISSIONS.BUDGETS_MANAGE) && "budgets",
      manages && "labels",
      createsKeys && "keys",
      createsKeys && "preset",
      reports && "reports",
      mcp && "mcp",
    ),
  };
}
