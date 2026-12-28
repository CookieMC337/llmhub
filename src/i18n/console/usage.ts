import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { SECTION_HEADER, errorGroups, type Allowed } from "./shared";

export function usageMessages(can: Allowed): MessageSelection {
  const spend = can(PERMISSIONS.SPEND_READ);
  const pricing = can(PERMISSIONS.PRICING_READ);
  const manage = pricing && can(PERMISSIONS.PRICING_MANAGE);
  return {
    Usage: [
      ...SECTION_HEADER,
      ...(spend
        ? [
            "days",
            "metrics",
            "charts",
            "group",
            "deleted",
            "withoutUsage",
            "system",
            "chargeback",
            "columns",
            "cache",
            "today",
            "range",
            "filters",
            "empty",
            "ok",
            "successRate",
            "summary",
            "exportPdf",
            "latencyValue",
            "pdf.byModel",
            "labels",
            "explorer",
          ]
        : []),
      ...(spend && pricing ? ["margin"] : []),
    ],
    ...(pricing
      ? {
          Markups: manage
            ? true
            : [
                "title",
                "subtitle",
                "readOnly",
                "emptyTitle",
                "empty",
                "scope",
                "deletedTarget",
                "ruleName",
                "allModels",
                "modelKind",
                "kind",
                "columns",
                "precedence",
                "lookup",
                "summaryStats",
                "summary",
                "search",
                "clear",
                "count",
                "noMatches",
              ],
        }
      : {}),
    ...(manage ? { Error: errorGroups("pricing") } : {}),
  };
}
