import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { PERMISSION_KEYS } from "@/components/security/permission-keys";
import { PERMISSIONS } from "@/lib/auth/permissions";
import type { Permission } from "@/types/auth";
import { ROLE_NAME, STEP_UP, SECTION_HEADER, errorGroups, securityErrors, type Allowed } from "./shared";

export function userMessages(can: Allowed, permissions: readonly Permission[]): MessageSelection {
  const read = can(PERMISSIONS.USERS_READ);
  const manage = read && can(PERMISSIONS.USERS_MANAGE);
  const secure = read && can(PERMISSIONS.USERS_SECURITY);
  const roles = can(PERMISSIONS.ROLES_MANAGE);
  return {
    Common: ["spendBudget", "blockedState"],
    Users: [
      ...SECTION_HEADER,
      ...(read
        ? [
            "emptyTitle",
            "empty",
            "noMatches",
            "searchPlaceholder",
            "actionsMenu",
            "columns",
            "ownerRole",
            "owner",
            "twoFactor",
            "passkeys",
            "mustChangePassword",
            "managed",
            "emergencyAccess",
            "credentialsSuspended",
            "contentOff",
            "access",
            "companyFilter",
          ]
        : []),
      ...(read && can(PERMISSIONS.SPEND_READ) ? ["usageAction", "logsAction"] : []),
      ...(read && can(PERMISSIONS.BUDGETS_MANAGE) ? ["budget"] : []),
      ...(manage
        ? [
            "create",
            "createTitle",
            "deleteTitle",
            "deleteConfirm",
            "fields",
            "blockAction",
            "changeRole",
            "changeRoleTitle",
            "changeRoleHint",
            "restoreCredentials",
            "requireChange",
            "initialPasswordHint",
            "contentAction",
            "createHint",
            "customRole",
            "pickRole",
            "accessMode",
            "toasts.created",
            "toasts.deleted",
            "toasts.blocked",
            "toasts.credentialsRestored",
            "toasts.roleChanged",
            "toasts.contentLogging",
            "setPassword",
            "setPasswordTitle",
            "setPasswordHint",
            "setPasswordStepUp",
            "toasts.passwordSet",
          ]
        : []),
      ...(secure
        ? [
            "resetTwoFactor",
            "resetTwoFactorHint",
            "emergencyAction",
            "revokeSessions",
            "toasts.sessionsRevoked",
            "emergencyHint",
            "toasts.twoFactorReset",
            "toasts.emergencyChanged",
          ]
        : []),
    ],
    Roles: [
      ...ROLE_NAME,
      ...(manage ? ["templateDescription", "templateBased"] : []),
      ...(roles
        ? [
            "title",
            "subtitle",
            "create",
            "createTitle",
            "editTitle",
            "edit",
            "reset",
            "builtIn",
            "protected",
            "actionsMenu",
            "templateDescription",
            "members",
            "permissionCount",
            "level",
            "domain",
            "columns",
            "fields",
            "missingTitle",
            "missingHint",
            "restore",
            "deleteTitle",
            "deleteConfirm",
            "toasts",
            "platformOnly",
            "platformOnlyHint",
            "levelsHint",
            "editorHint",
            "domainCount",
            "selectDomain",
            ...permissions.map((permission) => `permissions.${PERMISSION_KEYS[permission]}`),
          ]
        : []),
    ],
    Budgets: read && can(PERMISSIONS.BUDGETS_MANAGE) ? true : [],
    Security: [
      ...(secure || manage ? STEP_UP : []),
      ...securityErrors(
        (secure || manage) && "proof",
        manage && "password",
        (manage || secure) && "users",
        secure && "emergency",
        (roles || manage) && "grants",
        (roles || manage) && "roles",
      ),
    ],
    Error: errorGroups((manage || roles) && "roles", read && can(PERMISSIONS.BUDGETS_MANAGE) && "budgets"),
  };
}
