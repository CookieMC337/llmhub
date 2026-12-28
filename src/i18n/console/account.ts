import "server-only";
import type { MessageSelection } from "@/i18n/messages";
import { ENROLLMENT_FIELDS, permissionLabels } from "@/i18n/public-messages";
import { managementPermissions } from "@/lib/management/scope";
import type { Permission } from "@/types/auth";
import { ROLE_NAME, STEP_UP, securityErrors, type Allowed } from "./shared";

export function accountMessages(_can: Allowed, permissions: readonly Permission[]): MessageSelection {
  const grantable = managementPermissions(permissions);
  const canCreate = grantable.length > 0;
  return {
    Account: [
      "title",
      "subtitle",
      "owner",
      "tabs",
      "credentials",
      "preferences",
      "password",
      "twoFactor",
      "passkeys",
      "sessions",
      "activity",
      "mobileApp",
      ...(canCreate
        ? ["managementKeys"]
        : [
            "managementKeys.title",
            "managementKeys.description",
            "managementKeys.none",
            "managementKeys.empty",
            "managementKeys.scope",
            "managementKeys.expires",
            "managementKeys.expired",
            "managementKeys.neverExpires",
            "managementKeys.lastUsed",
            "managementKeys.neverUsed",
            "managementKeys.revoke",
            "managementKeys.revokeLabel",
            "managementKeys.revokeTitle",
            "managementKeys.revokeDescription",
            "managementKeys.revoked",
          ]),
    ],
    Security: [
      ...STEP_UP,
      ...ENROLLMENT_FIELDS,
      ...securityErrors("account", "proof", "password", "passkey", canCreate && "grants", canCreate && "managementKeys"),
    ],
    Roles: [...ROLE_NAME, ...permissionLabels(grantable)],
  };
}
