import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { PROVIDER_BADGES, SECTION_HEADER, errorGroups, type Allowed } from "./shared";

export function modelMessages(can: Allowed): MessageSelection {
  const manage = can(PERMISSIONS.MODELS_MANAGE);
  return {
    ModelBulk: manage ? ["filter", "select", "action", "confirm", "rest", "references", "result"] : ["filter"],
    Models: manage
      ? true
      : [
          ...SECTION_HEADER,
          "emptyTitle",
          "openCatalog",
          "search",
          "noMatches",
          "columns",
          "fields.extraNames",
          "billingSummary",
          "enabledState",
          "contextSummary",
          "contextEstimated",
          "intro",
          "count",
          "alsoKnownAs",
          "extraNameDisplay",
          "subscriptionDirectBadge",
          "subscriptionDirectBadgeHint",
          "summary",
        ],
    ModelCatalog: manage
      ? true
      : [
          "title",
          "subtitle",
          "lastRefresh",
          "neverRefreshed",
          "stats",
          "jev",
          "failedTitle",
          "failed",
          "search",
          "filter",
          "groupState",
          "groupToggle",
          "providers",
          "newProviders",
          "autoRoutes",
          "autoRoutesHint",
          "openModels",
          "columns",
          "source",
          "jevConfidence",
          "entryState",
          "entryToggle",
          "untrusted",
          "emptyTitle",
          "empty",
          "noResults",
          "more",
          "readOnly",
          "tag",
          "tagFilter",
          "tagOption",
          "role",
          "roleFilter",
          "roleOption",
          "autoRoutesMode",
          "capabilities",
        ],
    ModelTemplates: manage
      ? true
      : [
          "title",
          "subtitle",
          "emptyTitle",
          "empty",
          "readOnly",
          "columns",
          "rule.removed",
          "region",
          "keyCount",
          "search",
          "count",
          "noMatches",
          "condition",
          "summary",
        ],
    Providers: [...PROVIDER_BADGES, "channel", "kindName", "kindShort", "poolDetail"],
    Error: manage ? errorGroups("names", "models", "preset", "catalog", "inference", "upstream") : errorGroups(),
  };
}
