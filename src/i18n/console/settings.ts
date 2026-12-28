import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { isSubset, permissions as allPermissions, PERMISSIONS } from "@/lib/auth/permissions";
import type { Permission } from "@/types/auth";
import { PROVIDER_BADGES, ROLE_NAME, STEP_UP, errorGroups, securityErrors, type Allowed } from "./shared";

export function settingsMessages(can: Allowed, granted: readonly Permission[]): MessageSelection {
  const manage = can(PERMISSIONS.SETTINGS_MANAGE);
  const scim = manage && isSubset(allPermissions, granted);
  const signIn = manage
    ? ["sso", "check", "presets", "providerRoles", "accounts", "mapping", "ssoOnly", "providers", "dialog", "delete", "errors"]
    : [
        "dialog.platform",
        "providers.title",
        "providers.subtitle",
        "providers.emptyTitle",
        "providers.emptyBody",
        "providers.summary",
        "providers.status",
        "providers.ssoOnly",
        "providers.appRoles",
        "providers.scim",
        "providers.anyDomain",
        "providers.columns",
      ];
  return {
    Common: ["modelTest"],
    Settings: [
      "title",
      "subtitle",
      "tabs",
      "readOnly",
      "advanced",
      "general",
      "updates",
      "storage",
      "logging",
      "archive",
      "cache",
      "catalog",
      ...(manage
        ? ["save", "saved", "backups", "mobileApp"]
        : [
            "backups.description",
            "backups.health",
            "backups.error",
            "backups.secret",
            "backups.sheet",
            "backups.schedule",
            "backups.stored",
            "backups.destination.title",
            "backups.destination.subtitle",
            ...["title", "subtitle", "next", "last", "never", "signIns", "failed", "pruneFailed"].map((key) => "backups.status." + key),
            "mobileApp.description",
            "mobileApp.access",
            "mobileApp.verification",
            "mobileApp.lock",
            ...["title", "subtitle", "enabled", "thirdPartyTitle", "thirdParty", "detail", "detailOption", "detailHint"].map(
              (key) => "mobileApp.push." + key,
            ),
          ]),
      ...["description", "checklist", "matching", "endpoints", ...signIn].map((key) => "signIn." + key),
      ...(scim
        ? ["signIn.scim"]
        : ["token", "state", "since", "endpoint", "copyEndpoint", "mappingHint", "manageHint", "legacyTitle", "legacyBody"].map(
            (key) => "signIn.scim." + key,
          )),
    ],
    Roles: manage ? [...ROLE_NAME, "templateDescription"] : ROLE_NAME,
    ...(scim ? { Security: [...STEP_UP, ...securityErrors("proof")] } : {}),
    Usage: ["labels"],
    Providers: PROVIDER_BADGES,
    Error: manage ? errorGroups("settings", "catalog", "labels", "roles", "updater", "inference", "upstream") : errorGroups("upstream"),
  };
}
