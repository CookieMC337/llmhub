import "server-only";
import db from "@/lib/db/prisma";
import { AuthError } from "@/lib/auth/errors";
import { requireActor } from "@/lib/auth/guards";
import { hasPerm, PERMISSIONS } from "@/lib/auth/permissions";
import { companyOf, keyScope, spendScope } from "@/lib/auth/scope";
import { canOpenSection } from "@/lib/console/nav-access";
import { failingProviders, capRatio, nearCap, orderSteps, overviewTotals, rankAttention } from "@/lib/console/overview-view";
import { periodWindow } from "@/lib/embed/periods";
import { mayEmbed } from "@/lib/embed/widgets";
import { loadProviderHealth } from "@/lib/gateway/routing/health-report";
import { signInKinds } from "@/lib/gateway/upstreams/provider-kinds";
import { pauseActive } from "@/lib/keys/pause";
import { companyHref } from "@/lib/tenancy/company-view";
import { dailyUsageTotals } from "@/lib/usage/usage-totals";
import { money } from "@/lib/utils/money";
import type { AuthenticatedSession, Permission } from "@/types/auth";
import type { OverviewAttention, OverviewDay, OverviewPage, OverviewStep, ScopeKind } from "@/types/console";
import type { SpendScope } from "@/types/structure";

const HEALTH_MINUTES = 15;

async function overviewUsage(scope: SpendScope, now: Date) {
  const { days, from, to } = periodWindow("7d", now);
  const rows = await dailyUsageTotals(scope, from, to);
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const daily: OverviewDay[] = days.map((day) => {
    const row = byDay.get(day);
    return {
      day,
      spend: row?.cost ?? 0,
      requests: row?.requests ?? 0,
      errors: row?.errors ?? 0,
      tokens: row?.tokens ?? 0,
    };
  });
  const totals = overviewTotals(daily);
  const hasRequests =
    totals.week.requests > 0 ||
    (await db.orm.public.UsageDaily.where(scope)
      .where((usage, { fns }) => fns.and(usage.day.lt(from), usage.requests.gt(0)))
      .select("day")
      .first()) !== null;
  return { ...totals, hasRequests };
}

async function hasVisibleModel() {
  const subscriptions = signInKinds();
  const group = await db.orm.public.ModelGroup.where((group, { fns }) =>
    fns.or(
      group.deployments.none(),
      group.deployments.some((route) =>
        fns.or(
          route.kind.in(subscriptions),
          route.provider.none((provider) => fns.and(provider.internal.eq(true), provider.kind.notIn(subscriptions))),
        ),
      ),
    ),
  )
    .select("alias")
    .first();
  return group !== null;
}

async function overviewCompanies(company: string | null) {
  const rows = await db.orm.public.Organization.where(company ? { id: company } : {})
    .select("id", "alias", "spend", "maxBudget")
    .orderBy((row) => row.alias.asc())
    .all();
  if (company && !rows.length) throw new Error("NOT_FOUND");
  return rows;
}

async function overviewKeys(session: AuthenticatedSession, now: Date) {
  const rows = await db.orm.public.VirtualKey.where({ ...keyScope(session), kind: "api" })
    .where((key) => key.connectShare.none())
    .select("id", "keyAlias", "prefix", "spend", "maxBudget", "blocked", "paused", "pausedUntil")
    .include("member", (member) => member.select("paused", "pausedUntil"))
    .include("project", (project) => project.select("paused", "pausedUntil"))
    .include("team", (team) => team.select("paused", "pausedUntil"))
    .include("org", (org) => org.select("paused", "pausedUntil"))
    .orderBy((key) => key.createdAt.desc())
    .all();
  let active = 0;
  for (const key of rows) {
    if (key.blocked) continue;
    const held = [key, key.member, key.project, key.team, key.org].some(
      (holder) => holder && pauseActive(holder.paused, holder.pausedUntil, now),
    );
    if (!held) active++;
  }
  return { rows, counts: { total: rows.length, active } };
}

async function overviewBoosts(orgIds: string[], keyIds: string[], now: Date) {
  if (!orgIds.length && !keyIds.length) return new Map<string, number>();
  const boosts = await db.orm.public.TempBudget.where((boost, { fns }) =>
    fns.and(
      boost.until.gt(now),
      fns.or(
        ...(orgIds.length ? [fns.and(boost.entityType.eq("org"), boost.entityId.in(orgIds))] : []),
        ...(keyIds.length ? [fns.and(boost.entityType.eq("key"), boost.entityId.in(keyIds))] : []),
      ),
    ),
  )
    .groupBy("entityType", "entityId")
    .aggregate((aggregate) => ({ amount: aggregate.sum("amount") }));
  return new Map(boosts.map((row) => [`${row.entityType}:${row.entityId}`, money(row.amount)]));
}

async function overviewResources(
  session: AuthenticatedSession,
  company: string | null,
  now: Date,
  linkTo: (pathname: string, href: string) => string | null,
) {
  const [companies, keys] = await Promise.all([
    hasPerm(session.permissions, PERMISSIONS.TENANCY_READ) ? overviewCompanies(company) : null,
    hasPerm(session.permissions, PERMISSIONS.KEYS_READ) ? overviewKeys(session, now) : null,
  ]);
  const atRisk = (row: { spend: string; maxBudget: string }) => nearCap(capRatio(money(row.spend), money(row.maxBudget)));
  const orgs = companies?.filter(atRisk) ?? [];
  const tokens = keys?.rows.filter(atRisk) ?? [];
  const extra = await overviewBoosts(
    orgs.map((org) => org.id),
    tokens.map((key) => key.id),
    now,
  );
  const warnings: OverviewAttention[] = [];
  for (const org of orgs) {
    const ratio = capRatio(money(org.spend), money(org.maxBudget) + (extra.get(`org:${org.id}`) ?? 0));
    if (nearCap(ratio)) {
      warnings.push({
        kind: "budget",
        id: `company:${org.id}`,
        target: "company",
        name: org.alias,
        ratio: Math.min(1, ratio),
        href: linkTo("/companies", companyHref({ orgId: org.id, tab: null, node: null }, !company)),
      });
    }
  }
  for (const key of tokens) {
    const ratio = capRatio(money(key.spend), money(key.maxBudget) + (extra.get(`key:${key.id}`) ?? 0));
    if (nearCap(ratio)) {
      warnings.push({
        kind: "budget",
        id: `key:${key.id}`,
        target: "key",
        name: key.keyAlias || key.prefix,
        ratio,
        href: linkTo("/keys", `/keys/${encodeURIComponent(key.id)}`),
      });
    }
  }
  return { hasCompany: companies && !company ? companies.length > 0 : null, keys: keys?.counts ?? null, attention: warnings };
}

export async function loadOverview(expectedCompanyId?: string | null): Promise<OverviewPage> {
  const session = await requireActor();
  const company = companyOf(session);
  const scope: ScopeKind = company ? "company" : "platform";
  const can = (permission: Permission) => hasPerm(session.permissions, permission);
  const opens = (pathname: string) => canOpenSection(session.permissions, pathname, scope);
  const linkTo = (pathname: string, href = pathname) => (opens(pathname) ? href : null);
  if (!opens("/overview")) throw new AuthError("FORBIDDEN");
  if (expectedCompanyId !== undefined && expectedCompanyId !== company) throw new AuthError("INVALID_SCOPE");

  const platform = scope === "platform";
  const readsProviders = platform && can(PERMISSIONS.PROVIDERS_READ);
  const readsModels = platform && can(PERMISSIONS.MODELS_READ);
  const readsSpend = can(PERMISSIONS.SPEND_READ);
  const now = Date.now();
  const nowDate = new Date(now);

  const [providerCount, health, hasModel, resources, usage] = await Promise.all([
    readsProviders
      ? db.orm.public.ProviderConnection.aggregate((aggregate) => ({ providers: aggregate.count() })).then((row) => row.providers)
      : null,
    readsProviders ? loadProviderHealth(HEALTH_MINUTES) : null,
    readsModels ? hasVisibleModel() : null,
    overviewResources(session, company, nowDate, linkTo),
    readsSpend ? overviewUsage(spendScope(session), nowDate) : null,
  ]);

  const { hasCompany, keys, attention } = resources;
  const logsHref = linkTo("/logs");
  const steps: OverviewStep[] = [];
  if (providerCount !== null) steps.push({ id: "provider", done: providerCount > 0, href: linkTo("/providers") });
  if (hasModel !== null) steps.push({ id: "model", done: hasModel, href: linkTo("/models") });
  if (hasCompany !== null) steps.push({ id: "company", done: hasCompany, href: linkTo("/companies") });
  if (keys) steps.push({ id: "key", done: keys.total > 0, href: linkTo("/keys") });
  if (usage) {
    const playground = can(PERMISSIONS.PLAYGROUND_USE) ? linkTo("/developer", "/developer?tab=playground") : null;
    steps.push({ id: "request", done: usage.hasRequests, href: playground ?? logsHref });
  }

  const failing = health ? failingProviders(health.deployments, now) : [];
  for (const provider of failing) {
    attention.push({
      kind: "provider",
      id: `provider:${provider.name}`,
      name: provider.name,
      failures: provider.failures,
      cooling: provider.cooling,
      href: linkTo("/providers", "/providers?tab=health"),
    });
  }
  if (usage && usage.today.errors > 0) {
    attention.push({ kind: "errors", id: "errors:today", count: usage.today.errors, href: logsHref });
  }

  return {
    at: now,
    canEmbed: mayEmbed(session),
    steps: orderSteps(steps),
    today: usage?.today ?? null,
    week: usage?.week ?? null,
    daily: usage?.daily ?? null,
    usageHref: linkTo("/usage"),
    logsHref,
    keys,
    providers: providerCount !== null ? { total: providerCount, online: Math.max(0, providerCount - failing.length) } : null,
    attention: rankAttention(attention),
    concepts: [
      { id: "company", href: linkTo("/companies") },
      { id: "key", href: linkTo("/keys") },
      { id: "preset", href: platform ? linkTo("/models", "/models?tab=presets") : null },
      { id: "guardrail", href: linkTo("/guardrails") },
    ],
  };
}
