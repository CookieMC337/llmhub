import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { BUDGET_SUMMARY, MCP_RULES, errorGroups, type Allowed } from "./shared";

export function keyMessages(can: Allowed): MessageSelection {
  const manage = can(PERMISSIONS.KEYS_MANAGE);
  const budget = can(PERMISSIONS.BUDGETS_MANAGE);
  const mcp = can(PERMISSIONS.MCP_MANAGE) || can(PERMISSIONS.MCP_INSTALL);
  return {
    Common: ["pause", "spendBudget", ...(manage ? ["tenancy.step"] : [])],
    Keys: [
      "title",
      "subtitle",
      "searchPlaceholder",
      "empty",
      "emptyTitle",
      "noMatches",
      "overview",
      "columns",
      "state",
      "allModels",
      "modelCount",
      "contentOff",
      "binding",
      "noMatchesHint",
      "restrictedChip",
      "filters",
      "detail",
      "actionsMenu",
      ...(manage
        ? [
            "create",
            "gettingStarted",
            "fields",
            "endpoints",
            "windows",
            "revoke",
            "revokeConfirm",
            "rotate",
            "rotateConfirm",
            "pause",
            "resume",
            "toasts",
            "edit",
            "dialogTitle",
            "dialogSubmit",
            "access",
            "accessMode",
            "accessSummary",
            "accountMode",
            "accounts",
            "wizard",
            "secret",
            "section",
          ]
        : [
            "accessSummary.all",
            "accessSummary.some",
            "accessSummary.more",
            "fields.templates",
            "fields.models",
            "fields.rpm",
            "fields.tpm",
            "fields.maxRequestCost",
            "fields.allowedIps",
            "fields.endpoints",
            "fields.logContentHint",
            "endpoints.name",
            "windows.title",
            "windows.hint",
            "windows.dayShort",
          ]),
      ...(budget ? ["budget"] : []),
      ...(mcp ? ["mcp"] : []),
    ],
    Budgets: budget ? true : BUDGET_SUMMARY,
    ModelTemplates: ["matchCount"],
    ...(manage ? { Providers: ["kindShort"] } : {}),
    ...(mcp ? { Mcp: MCP_RULES } : {}),
    Error: errorGroups(manage && "keys", manage && "preset", manage && "tenancy", budget && "budgets", manage && "names", mcp && "mcp"),
  };
}
