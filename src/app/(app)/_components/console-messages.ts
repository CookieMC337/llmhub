import "server-only";
import { visibleNav } from "./nav-data";
import { accountMessages } from "@/i18n/console/account";
import { companyMessages } from "@/i18n/console/companies";
import { guardrailMessages } from "@/i18n/console/guardrails";
import { keyMessages } from "@/i18n/console/keys";
import { knowledgeMessages } from "@/i18n/console/knowledge";
import { logMessages } from "@/i18n/console/logs";
import { mcpMessages } from "@/i18n/console/mcp";
import { modelMessages } from "@/i18n/console/models";
import { overviewMessages } from "@/i18n/console/overview";
import { providerMessages } from "@/i18n/console/providers";
import { settingsMessages } from "@/i18n/console/settings";
import { errorGroups, type Allowed } from "@/i18n/console/shared";
import { usageMessages } from "@/i18n/console/usage";
import { userMessages } from "@/i18n/console/users";
import type { MessageSelection } from "@/i18n/messages";
import { hasPerm, PERMISSIONS } from "@/lib/auth/permissions";
import type { Permission } from "@/types/auth";
import type { ConsoleScopeState, ScopeKind } from "@/types/console";

const PII_PLACEHOLDERS = { Guardrails: ["entityLabel"], Logs: ["detail.placeholder"], Markdown: true } satisfies MessageSelection;

function updaterMessages(manage: boolean) {
  if (manage) return ["updater"];
  return [
    "missing",
    "lastSeen",
    "image",
    "running",
    "latest",
    "unknown",
    "never",
    "diskLabel",
    "disk",
    "diskLow",
    "outcome",
    "pinned",
    "issue",
    "install",
    "installLabel",
    "installing",
    "dashboardTitle",
    "service",
    "serviceProgress",
    "queued",
    "staleProgress",
    "phaseHint",
    "historyEmpty",
    "runServices",
    "downloadBytes",
    "downloadLayers",
    "startup",
    "missingTitle",
    "offlineHint",
    "pinnedShort",
    "summary",
    "runTitle",
    "stepsLabel",
    "step",
    "downloadStarting",
    "recoveryHint",
    "installedAt",
    "checkedAt",
    "duration",
    "runTook",
    "phaseTook",
    "chime",
    "chimeHint",
    "chimeTest",
    "details",
    "runStep",
  ].map((key) => `updater.${key}`);
}

export function shellMessages(
  permissions: readonly Permission[],
  { scope, canSwitch }: Pick<ConsoleScopeState, "scope" | "canSwitch">,
): MessageSelection {
  const scopes: ScopeKind[] = canSwitch ? ["platform", "company"] : [scope.kind];
  const labels = scopes.flatMap((kind) =>
    visibleNav(permissions, kind).flatMap((section) => [section.labelKey, ...section.items.map((item) => item.labelKey)]),
  );
  const read = hasPerm(permissions, PERMISSIONS.SETTINGS_READ);
  const manage = read && hasPerm(permissions, PERMISSIONS.SETTINGS_MANAGE);
  return {
    Common: [
      "save",
      "cancel",
      "delete",
      "edit",
      "refresh",
      "retry",
      "search",
      "noResults",
      "notLoaded",
      "loadFailed",
      "advanced",
      "copy",
      "copied",
      "copyFailed",
      "done",
      "unsaved",
      "close",
      "test",
      "import",
      "actions",
      "status",
      "all",
      "none",
      "empty",
      "signOut",
      "health",
      "theme",
      "continue",
      "back",
      "version",
      "live",
      "steps",
      "project",
      ...(read ? updaterMessages(manage) : []),
    ],
    Error: manage ? errorGroups("updater") : errorGroups(),
    Sidebar: [
      "appName",
      "sidebar",
      "primaryNav",
      "location",
      "details",
      "toggleCollapsed",
      "openMenu",
      "goHome",
      "account",
      "scope",
      "userMenu",
      "mobileApp",
      ...new Set(labels),
    ],
    ...(hasPerm(permissions, PERMISSIONS.KNOWLEDGE_READ) ? { KnowledgeVector: ["navAlert"] } : {}),
  };
}

export const CONSOLE_MESSAGES = {
  "/account": accountMessages,
  "/chat": () => ({ Chat: true, ChatThread: true, ...PII_PLACEHOLDERS, Error: errorGroups("chat", "inference", "upstream") }),
  "/companies": companyMessages,
  "/developer": (can) => ({
    Developer: true,
    ...(can(PERMISSIONS.KEYS_READ) ? { ApiRef: true, Connect: true } : {}),
    ...(can(PERMISSIONS.PLAYGROUND_USE) ? { Playground: true } : {}),
    Error: errorGroups("upstream", can(PERMISSIONS.KEYS_READ) && "tools", can(PERMISSIONS.PLAYGROUND_USE) && "playground"),
  }),
  "/guardrails": guardrailMessages,
  "/keys": keyMessages,
  "/knowledge": knowledgeMessages,
  "/logs": logMessages,
  "/mcp": mcpMessages,
  "/models": modelMessages,
  "/overview": overviewMessages,
  "/providers": providerMessages,
  "/settings": settingsMessages,
  "/usage": usageMessages,
  "/users": userMessages,
} satisfies Record<string, (can: Allowed, permissions: readonly Permission[], platform: boolean) => MessageSelection>;

export type ConsoleSection = keyof typeof CONSOLE_MESSAGES;

export function sectionMessages(section: ConsoleSection, permissions: readonly Permission[], platform = true): MessageSelection {
  return CONSOLE_MESSAGES[section]((permission) => hasPerm(permissions, permission), permissions, platform);
}
