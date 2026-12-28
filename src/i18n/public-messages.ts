import "server-only";
import { PERMISSION_KEYS } from "@/components/security/permission-keys";
import { choicesWithin } from "@/lib/mcp/system/permissions";
import type { Permission } from "@/types/auth";
import type { MessageSelection } from "./messages";

export const ROOT_MESSAGES = {
  Common: ["appName", "titleTemplate", "metaDescription", "goHome", "loading"],
  Error: ["boundary", "notFound"],
} satisfies MessageSelection;

export const PROOF_FIELDS = ["codeLabel", "codeHint", "recoveryCodeLabel", "recoveryCodeHint", "switchMethod"];
export const ENROLLMENT_FIELDS = [
  "qrAlt",
  "enrollStepApp",
  "enrollStepScan",
  "enrollStepConfirm",
  "openInApp",
  "manualKey",
  "copyKey",
  "recoveryTitle",
  "recoveryIntro",
  "recoveryListLabel",
  "copyAll",
  "download",
  "recoveryFileHeader",
  "storedConfirm",
];

export const PUBLIC_MESSAGES = {
  login: {
    Auth: ["login"],
    Common: ["copied", "copyFailed"],
    Security: [
      ...PROOF_FIELDS,
      ...ENROLLMENT_FIELDS,
      "errors.code.shared",
      "errors.code.login",
      "errors.code.password",
      "errors.code.proof",
      "errors.code.passkey",
    ],
  },
  register: { Auth: ["register"] },
  forgot: { Auth: ["forgot"] },
  reset: { Auth: ["reset"], Security: ["errors.code.shared", "errors.code.password"] },
  confirmation: { AppConnect: true },
  setup: { Setup: true },
  subAdd: {
    Common: ["loadFailed", "retry", "copied", "copyFailed", "cancel"],
    Error: [
      "code.shared.other",
      "code.shared.VALIDATION",
      "code.shared.NOT_FOUND",
      "code.shared.RATE_LIMITED",
      "code.signIn.SIGN_IN_EXPIRED",
      "code.signIn.SIGN_IN_DENIED",
      "code.signIn.SIGN_IN_FAILED",
      "code.providers.ANTIGRAVITY_NO_PROJECT",
      "code.subAdd",
    ],
    Providers: [
      "kindShort",
      "signIn.title",
      "signIn.account",
      "signIn.plan",
      "signIn.status",
      "signIn.start",
      "signIn.codeTitle",
      "signIn.codeHint",
      "signIn.open",
      "signIn.waiting",
      "signIn.cancel",
      "signIn.copy",
      "signIn.pasteTitle",
      "signIn.pasteHint",
      "signIn.pasteLabel",
      "signIn.finish",
    ],
    SubAdd: true,
  },
} satisfies Record<string, MessageSelection>;

export function permissionLabels(permissions: readonly Permission[]) {
  return permissions.map((permission) => `permissions.${PERMISSION_KEYS[permission]}.label`);
}

export function systemPermissionMessages(permissions: readonly Permission[]) {
  const grantable = choicesWithin(permissions).map((choice) => choice.permission);
  const empty = ["system.noChoicesTitle", "system.noChoices"];
  if (!grantable.length) return { Mcp: empty, Roles: [] };
  return {
    Mcp: [
      ...empty,
      "system.capped",
      "system.area",
      "system.areaHint",
      "system.areaCount",
      "system.mode",
      "system.selectArea",
      ...grantable.map((permission) => `system.unlocks.${PERMISSION_KEYS[permission]}`),
    ],
    Roles: permissionLabels(grantable),
  };
}

export function consentMessages(grantable: readonly Permission[] | null): MessageSelection {
  const errors = ["code.shared", "code.oauth.OAUTH_REQUEST_EXPIRED"];
  if (grantable === null) {
    return {
      OAuth: [
        "error",
        "consent.heading",
        "consent.subtitle",
        "consent.unnamed",
        "consent.verified",
        "consent.unverified",
        "consent.verifiedHint",
        "consent.unverifiedHint",
        "consent.returnsTo",
        "consent.loopbackWarning",
        "consent.signedInAs",
        "consent.noPermission",
        "consent.deny",
        "consent.returning",
        "consent.returningHint",
      ],
      Error: errors,
    };
  }
  const { Mcp, Roles } = systemPermissionMessages(grantable);
  return {
    OAuth: ["consent", "error"],
    Mcp: ["access.level", ...Mcp],
    Roles,
    Error: [...errors, "code.oauth.OAUTH_SERVER_REQUIRED", "code.oauth.OAUTH_KNOWLEDGE_REQUIRED", "code.oauth.OAUTH_PERMISSION_REQUIRED"],
  };
}
