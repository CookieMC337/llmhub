import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { PROVIDER_BADGES, errorGroups, type Allowed } from "./shared";

export function knowledgeMessages(can: Allowed): MessageSelection {
  const manage = can(PERMISSIONS.KNOWLEDGE_MANAGE);
  return {
    Knowledge: [
      "title",
      "subtitle",
      "emptyTitle",
      "empty",
      "readOnly",
      "noMatches",
      "search",
      "companyFilter",
      "allCompanies",
      "columns",
      "status",
      "fileCounts",
      "failedCount",
      "expires",
      "noMatchesHint",
      "ownerLine",
      "indexingCount",
      "filesButton",
      "filesFor",
      "howItWorks",
      "disabledTitle",
      "disabled",
      "copyId",
      "dimensionsLine",
      "storage",
      "folders",
      "documents",
      "sources",
      ...(manage
        ? [
            "add",
            "deleteConfirm",
            "deleteHint",
            "toasts",
            "dialog",
            "upload",
            "editFor",
            "deleteFor",
            "connections",
            "editStore",
            "tiles",
            "text",
          ]
        : ["dialog.description"]),
      ...(manage && can(PERMISSIONS.SETTINGS_MANAGE) ? ["access"] : []),
    ],
    KnowledgeVector: manage ? true : ["title", "body", "member", "navAlert"],
    ...(manage ? { Common: ["modelTest"], Providers: PROVIDER_BADGES } : {}),
    Error: manage ? errorGroups("knowledgeRead", "knowledge", "inference", "upstream") : errorGroups("knowledgeRead"),
  };
}
