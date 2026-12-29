import "server-only";
import db from "@/lib/db/prisma";
import { REPORTED_COST_KINDS } from "@/lib/gateway/billing/cost";
import { splitTag } from "@/lib/gateway/catalog/model-catalog";
import { minuteClock, PRICE_WINDOW_FIELDS, priceAt, priceWindowRates } from "@/lib/gateway/billing/price-schedule";
import { routePool } from "@/lib/gateway/routing/route-pool";
import { attachModelFacts, systemOneFacts } from "@/lib/gateway/routing/model-facts";
import { modeSupport } from "@/lib/gateway/dispatch/service-mode";
import { extraNamesOf, hiddenExtraNamesOf } from "@/lib/gateway/catalog/model-names";
import { variantsOf } from "@/lib/gateway/catalog/model-variants";
import { publicCapabilities } from "@/lib/models/capabilities";
import { money } from "@/lib/utils/money";
import type { CostRates, PriceSchedule } from "@/types/billing";
import type { ModelPricing, ModelVariantRoute, PublicModel, TokenPricing } from "@/types/models";
import type { PooledFactTarget, PublicPool } from "@/types/routing";

const POOLS: readonly PublicPool[] = ["api", "subscription"];

function variantPools(variants: unknown, routes: PooledFactTarget[]): ModelVariantRoute[] {
  return variantsOf(variants)
    .map((variant) => ({
      variant,
      pools: POOLS.filter((pool) => routes.some((route) => route.pool === pool && modeSupport(route, variant) !== "none")),
    }))
    .filter((route) => route.pools.length);
}

function poolCapabilities(routes: PooledFactTarget[]): PublicModel["capabilities"] {
  const known = POOLS.flatMap((pool) => {
    const found = publicCapabilities(routes.filter((route) => route.pool === pool).flatMap((route) => route.facts ?? []));
    return found ? [[pool, found] as const] : [];
  });
  return known.length ? Object.fromEntries(known) : undefined;
}

function perToken(per1k: number): string {
  return (per1k / 1000).toFixed(13).replace(/\.?0+$/, "") || "0";
}

function tokenPricing(rates: CostRates): TokenPricing {
  return { prompt: perToken(rates.cost_input_per_1k), completion: perToken(rates.cost_output_per_1k) };
}

export function modelPricing(
  group: { billing_mode: string; schedule: PriceSchedule; deployments: (CostRates & { kind: string })[] },
  at: Date,
): ModelPricing | null {
  if (group.billing_mode === "custom") {
    const current = tokenPricing(priceAt(group.schedule, at));
    if (!group.schedule.windows.length) return current;
    return {
      ...current,
      schedule: {
        time_zone: group.schedule.time_zone,
        default: tokenPricing(group.schedule.price),
        windows: group.schedule.windows.map((window) => ({
          start: minuteClock(window.start_minute),
          end: minuteClock(window.end_minute),
          ...tokenPricing(window),
        })),
      },
    };
  }
  const [first] = group.deployments;
  if (!first || group.deployments.some((dep) => REPORTED_COST_KINDS.has(dep.kind))) return null;
  const uniform = group.deployments.every(
    (dep) => dep.cost_input_per_1k === first.cost_input_per_1k && dep.cost_output_per_1k === first.cost_output_per_1k,
  );
  if (!uniform || (first.cost_input_per_1k === 0 && first.cost_output_per_1k === 0)) return null;
  return tokenPricing(first);
}

export async function pricedModels(at: Date, aliases?: string[]): Promise<PublicModel[]> {
  if (aliases && !aliases.length) return [];
  const groups = await db.orm.public.ModelGroup.select(
    "alias",
    "vendor",
    "displayName",
    "billingMode",
    "priceInput",
    "priceOutput",
    "priceTimeZone",
    "variants",
    "extraNames",
    "hiddenExtraNames",
    "subscriptionDirect",
  )
    .include("priceWindows", (windows) => windows.select(...PRICE_WINDOW_FIELDS).orderBy((window) => window.startMinute.asc()))
    .include("deployments", (deployments) =>
      deployments
        .select("kind", "model", "providerId", "costInput", "costOutput")
        .include("provider", (provider) => provider.select("kind", "internal")),
    )
    .where({ enabled: true })
    .where((group, { fns }) => (aliases ? group.alias.in(aliases) : fns.and()))
    .orderBy((group) => group.alias.asc())
    .all();
  const targets = groups.map((group) =>
    group.deployments.map((dep): PooledFactTarget => ({
      kind: dep.kind,
      model: dep.model,
      provider_id: dep.providerId ?? "",
      pool: routePool(dep),
    })),
  );
  await attachModelFacts(targets.flat());
  return groups.map((group, index) => {
    const priced = (pool: PublicPool) =>
      modelPricing(
        {
          billing_mode: group.billingMode,
          schedule: {
            price: { cost_input_per_1k: money(group.priceInput), cost_output_per_1k: money(group.priceOutput) },
            time_zone: group.priceTimeZone,
            windows: group.priceWindows.map(priceWindowRates),
          },
          deployments: group.deployments
            .filter((dep) => routePool(dep) === pool)
            .map((dep) => ({
              kind: dep.kind,
              cost_input_per_1k: money(dep.costInput),
              cost_output_per_1k: money(dep.costOutput),
            })),
        },
        at,
      );
    const extraNames = extraNamesOf(group.extraNames);
    const systemOne = targets[index]
      .filter((route) => route.pool === "api")
      .map(systemOneFacts)
      .find(Boolean);
    const capabilities = poolCapabilities(targets[index] ?? []);
    return {
      alias: group.alias,
      ...(systemOne ? { systemOne } : {}),
      ...(capabilities ? { capabilities } : {}),
      vendor: group.vendor,
      displayName: group.displayName,
      tags: [splitTag(group.alias).tag].filter(Boolean),
      pools: [...new Set(group.deployments.map(routePool))],
      pricing: priced("api"),
      subscriptionPricing: priced("subscription"),
      variants: variantPools(group.variants, targets[index] ?? []),
      extraNames,
      hiddenExtraNames: hiddenExtraNamesOf(group.hiddenExtraNames, extraNames),
      subscriptionDirect: Boolean(group.subscriptionDirect),
    };
  });
}
