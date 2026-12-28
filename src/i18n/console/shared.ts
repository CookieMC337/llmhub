import "server-only";
import { PROOF_FIELDS } from "@/i18n/public-messages";
import type { Permission } from "@/types/auth";

type ErrorGroup = keyof typeof import("../../../lang/en/Error.json").code;
type SecurityGroup = keyof typeof import("../../../lang/en/Security.json").errors.code;
export type Allowed = (permission: Permission) => boolean;

export const PROVIDER_BADGES = ["pool", "poolHint", "signIn.plan"];
export const ROLE_NAME = ["templateName", "noRole"];
export const STEP_UP = [...PROOF_FIELDS, "stepUpLabel"];
export const SECTION_HEADER = ["title", "subtitle", "tab"];
export const BUDGET_SUMMARY = ["periods", "periodCustom", "resetsWithPeriod", "enforcementSummary", "exhausts", "mode", "enforcement"];
export const MCP_RULES = ["hosted", "media.badge", "action", "access", "assign.source"];

export function errorGroups(...groups: (ErrorGroup | false)[]) {
  return ["code.shared", ...groups.filter(Boolean).map((group) => `code.${group}`)];
}

export function securityErrors(...groups: (SecurityGroup | false)[]) {
  return ["errors.code.shared", ...groups.filter(Boolean).map((group) => `errors.code.${group}`)];
}
