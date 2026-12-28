import { usageQueryParams } from "@/lib/usage/usage-query";
import type { UsageQuery } from "@/types/usage";

export const TENANT_FILTERS = [
  { key: "orgId", group: "org", source: "orgs" },
  { key: "teamId", group: "team", source: "teams" },
  { key: "projectId", group: "project", source: "projects" },
  { key: "memberId", group: "member", source: "members" },
  { key: "keyId", group: "key", source: "keys" },
  { key: "userId", group: "user", source: "users" },
] as const;

export type TenantGroup = (typeof TENANT_FILTERS)[number]["group"];

export function usageFilterState(query: UsageQuery) {
  const count = TENANT_FILTERS.filter(({ key }) => query[key]).length + Number(Boolean(query.model));
  return {
    active: count + Number(Boolean(query.labelKey || query.labelValue)),
    narrowed: count > 0 || Boolean(query.labelValue),
  };
}

export function usageExportLinks(query: UsageQuery) {
  const chargeback = new URLSearchParams({ days: String(query.days) });
  const pdf = new URLSearchParams(chargeback);
  for (const [key, value] of Object.entries(usageQueryParams(query))) {
    if (!value) continue;
    chargeback.set(key, value);
    if (key === "model" || key === "labelKey" || key === "labelValue") pdf.set(key, value);
  }
  return {
    chargeback: `/internal-api/usage/chargeback?${chargeback}`,
    pdf: `/internal-api/usage/export?${pdf}`,
  };
}
