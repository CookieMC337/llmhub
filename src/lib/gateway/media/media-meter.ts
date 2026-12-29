import "server-only";
import { recordUsage, recordUsageOrLog } from "@/lib/gateway/billing/billing";
import { REPORTED_COST_KINDS } from "@/lib/gateway/billing/cost";
import { spendTag } from "@/lib/gateway/access/gate";
import { CLIENT_CLOSED_STATUS, GateError, isClientClosed } from "@/lib/gateway/errors";
import { withImageTokenEstimate } from "@/lib/gateway/media/image-usage";
import { mediaSpecFor } from "@/lib/gateway/media/media-models";
import { operatorRates } from "@/lib/gateway/media/media-price-cache";
import { pricedMeasure, rateFor, withSpecDefaults } from "@/lib/gateway/media/media-rates";
import { modalityOf } from "@/lib/gateway/media/media-routes";
import { speaksOpenRouter } from "@/lib/gateway/upstreams/openrouter-media";
import { errorFields } from "@/lib/logging/format";
import { logger } from "@/lib/logging/logger";
import type { MeteredHit } from "@/lib/gateway/billing/meter";
import type { JsonMap, Principal } from "@/types/gateway";
import type { TokenUsage } from "@/types/billing";
import type { Deployment } from "@/types/routing";
import type { MediaCharge, MediaMeasure, MediaModelSpec, MediaOperation, MediaRate, MediaUnit } from "@/types/media";

const TOKEN_UNITS: ReadonlySet<MediaUnit> = new Set(["input_token", "output_token"]);

type ChargeInput = {
  deployment: Deployment;
  alias: string;
  operation: MediaOperation;
  measure: MediaMeasure;
  usage: Partial<TokenUsage>;
};

function reportedCost(deployment: Deployment, usage: Partial<TokenUsage>): number | null {
  const cost = usage.cost;
  return REPORTED_COST_KINDS.has(deployment.kind) && typeof cost === "number" && Number.isFinite(cost) && cost >= 0 ? cost : null;
}

async function storedRates(alias: string): Promise<MediaRate[] | null> {
  try {
    return await operatorRates(alias);
  } catch (err) {
    logger.warn("billing.media_price_failed", { model: alias, ...errorFields(err) });
    return null;
  }
}

function measured(input: ChargeInput): MediaMeasure {
  const measure = {
    ...input.measure,
    quantities: input.measure.quantities.filter((quantity) => Number.isFinite(quantity.quantity) && quantity.quantity > 0),
  };
  if (modalityOf(input.operation) !== "image") return measure;
  return withImageTokenEstimate(measure, mediaSpecFor([input.deployment.model, input.alias]));
}

function approximated(spec: MediaModelSpec, measure: MediaMeasure): boolean {
  if (!spec.estimated) return false;
  return measure.quantities.some((quantity) => !TOKEN_UNITS.has(quantity.unit) && rateFor(quantity, spec.rates) !== null);
}

export async function mediaCharge(input: ChargeInput): Promise<MediaCharge> {
  const modality = modalityOf(input.operation);
  const spec = mediaSpecFor([input.deployment.model, input.alias]);
  const measure = spec ? withSpecDefaults(measured(input), spec.defaults) : measured(input);
  const estimated = Boolean(measure.estimated);
  const charge = (source: MediaCharge["source"], rates: readonly MediaRate[], listed: number | null, purchase: number | null): MediaCharge => ({
    modality,
    operation: input.operation,
    source,
    estimated,
    lines: pricedMeasure(measure, rates).lines,
    purchase,
    listed,
  });
  const reference = spec?.rates.length ? pricedMeasure(measure, spec.rates) : null;
  const referenceCost = reference?.matched ? reference.total : null;
  const reported = reportedCost(input.deployment, input.usage);
  if (reported !== null) return charge("upstream", [], reported, reported);
  const operator = await storedRates(input.alias);
  if (operator) {
    const priced = pricedMeasure(measure, operator);
    if (priced.matched) return charge("operator", operator, priced.total, referenceCost ?? priced.total);
  }
  if (spec && reference?.matched) {
    return { ...charge("reference", spec.rates, reference.total, reference.total), estimated: estimated || approximated(spec, measure) };
  }
  const tokens = (input.usage.prompt_tokens ?? 0) + (input.usage.completion_tokens ?? 0);
  return charge(tokens > 0 ? "tokens" : "none", [], null, null);
}

function billedTokens(deployment: Deployment, measure: MediaMeasure, tokens: Partial<TokenUsage>): Partial<TokenUsage> {
  const characters = measure.quantities.find((quantity) => quantity.unit === "character")?.quantity;
  if (measure.operation !== "audio.speech" || !characters || !speaksOpenRouter(deployment.kind)) return tokens;
  return { ...tokens, prompt_tokens: characters };
}

async function safeCharge(input: ChargeInput): Promise<MediaCharge | undefined> {
  try {
    return await mediaCharge(input);
  } catch (err) {
    logger.error("billing.media_charge_failed", { model: input.alias, operation: input.operation, ...errorFields(err) });
    return undefined;
  }
}

export function mediaMeter(
  principal: Principal,
  model: string,
  body: JsonMap,
  operation: MediaOperation,
): {
  ok(hit: MeteredHit, measure: MediaMeasure, response?: unknown, tokens?: Partial<TokenUsage>): Promise<number>;
  cancelled(hit: MeteredHit, measure: MediaMeasure, response?: unknown, tokens?: Partial<TokenUsage>): Promise<number>;
  fail(err: unknown, hit?: MeteredHit): Promise<void>;
} {
  const started = Date.now();
  const base = { principal, model, tag: spendTag(body), request: body };
  const book = async (
    hit: MeteredHit,
    measure: MediaMeasure,
    response: unknown,
    reported: Partial<TokenUsage>,
    status: number,
    outcome: "ok" | "cancelled",
  ) => {
    const tokens = billedTokens(hit.dep, measure, reported);
    const media = await safeCharge({ deployment: hit.dep, alias: hit.group.alias, operation, measure, usage: tokens });
    return recordUsage({
      ...base,
      deployment: hit.dep,
      group: hit.group,
      usage: tokens,
      status,
      outcome,
      latencyMs: Date.now() - started,
      response,
      ...(media ? { media } : {}),
    });
  };
  return {
    ok: (hit, measure, response = hit.json, tokens = {}) => book(hit, measure, response, tokens, hit.status ?? 200, "ok"),
    cancelled: (hit, measure, response = hit.json, tokens = {}) => book(hit, measure, response, tokens, CLIENT_CLOSED_STATUS, "cancelled"),
    fail: (err, hit) =>
      recordUsageOrLog({
        ...base,
        deployment: hit?.dep,
        group: hit?.group,
        status: err instanceof GateError ? err.status : 502,
        outcome: principal.trace?.guardBlocked ? "guardrail_blocked" : isClientClosed(err) ? "cancelled" : "error",
        latencyMs: Date.now() - started,
        error: err,
      }),
  };
}
