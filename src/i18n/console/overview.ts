import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { allowedMetrics } from "@/lib/embed/catalog";
import type { Permission } from "@/types/auth";
import type { Allowed } from "./shared";

export function overviewMessages(can: Allowed, permissions: readonly Permission[], platform: boolean): MessageSelection {
  const keys = can(PERMISSIONS.KEYS_READ);
  const companies = can(PERMISSIONS.TENANCY_READ);
  const embed = allowedMetrics(permissions, platform ? "platform" : "company").length > 0 || (platform && can(PERMISSIONS.SETTINGS_MANAGE));
  return {
    Overview: [
      "title",
      "subtitle",
      "updated",
      "refreshing",
      "concepts.title",
      "attention.title",
      "attention.count",
      "attention.more",
      "attention.empty",
      "attention.description",
      "setup.title",
      "setup.summary",
      "setup.progress",
      "setup.status",
      "setup.next",
      "setup.open",
      "setup.openNamed",
      ...(embed ? ["widgets", "embedWidgets"] : []),
      ...(keys || companies ? ["attention.budgets", "attention.budget", "attention.budgetUsed"] : []),
      ...(keys ? ["setup.steps.key", "concepts.key", "stats.activeKeys", "stats.keysTotal"] : []),
      ...(companies ? ["concepts.company"] : []),
      ...(companies && platform ? ["setup.steps.company"] : []),
      ...(platform && can(PERMISSIONS.MODELS_READ) ? ["setup.steps.model", "concepts.preset"] : []),
      ...(can(PERMISSIONS.SETTINGS_READ) ? ["concepts.guardrail"] : []),
      ...(platform && can(PERMISSIONS.PROVIDERS_READ)
        ? ["setup.steps.provider", "attention.providers", "attention.provider", "stats.providersOnline", "stats.providersTotal"]
        : []),
      ...(can(PERMISSIONS.SPEND_READ)
        ? [
            "live",
            "polling",
            "activity",
            "outcomes",
            "setup.steps.request",
            "attention.requests",
            "attention.errors",
            "attention.today",
            "stats.spendToday",
            "stats.requestsToday",
            "stats.weekSpend",
            "stats.weekRequests",
            "stats.tokensToday",
            "stats.weekTokens",
          ]
        : []),
    ],
  };
}
