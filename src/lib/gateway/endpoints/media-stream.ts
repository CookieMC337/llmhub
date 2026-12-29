import "server-only";
import { usageFromUnknown } from "@/lib/gateway/billing/billing";
import { openUpstreamStream, withDeployment } from "@/lib/gateway/dispatch/chat";
import { asRecord } from "@/lib/gateway/core";
import { costFilter } from "@/lib/gateway/billing/cost-cap";
import { mediaMeter } from "@/lib/gateway/media/media-meter";
import { relaySse } from "@/lib/gateway/protocols/sse";
import { jsonFormBody, prepareBody, withDeploymentModel } from "@/lib/gateway/dispatch/upstream";
import { errorFields } from "@/lib/logging/format";
import { logger } from "@/lib/logging/logger";
import type { JsonMap, Principal, ProxyFirstResult } from "@/types/gateway";
import type { TokenUsage } from "@/types/billing";
import type { MediaMeasure, MediaOperation } from "@/types/media";

export type StreamMeasure = (last: JsonMap | null, text: string, reported: Partial<TokenUsage>) => MediaMeasure;

export function wantsStream(body: JsonMap): boolean {
  return body.stream === true || body.stream === "true";
}

function streamedMeasure(
  operation: MediaOperation,
  measure: StreamMeasure,
  last: JsonMap | null,
  text: string,
  reported: Partial<TokenUsage>,
): MediaMeasure {
  try {
    return measure(last, text, reported);
  } catch (err) {
    logger.error("billing.media_measure_failed", { operation, ...errorFields(err) });
    return { operation, quantities: [], estimated: true };
  }
}

export async function streamMedia(input: {
  req: Request;
  principal: Principal;
  model: string;
  aliases: string[];
  path: string;
  body: JsonMap;
  form?: FormData;
  operation: MediaOperation;
  measure: StreamMeasure;
}): Promise<Response> {
  const usage = mediaMeter(input.principal, input.model, input.body, input.operation);
  const routed = await withDeployment(
    input.aliases,
    input.principal.routeLimits,
    async (dep, group) => {
      const fields = await jsonFormBody(dep, input.path, input.form);
      const form = fields ? undefined : withDeploymentModel(input.form, dep.model);
      return openUpstreamStream({
        dep,
        group,
        req: input.req,
        path: input.path,
        payload: form ? {} : prepareBody(dep, input.path, { ...(fields ?? input.body), stream: true }, group.strategy),
        form: form instanceof FormData ? form : undefined,
      });
    },
    {
      deferRelease: true,
      cost: costFilter(input.principal, input.body, input.form),
      principal: input.principal,
      signal: input.req.signal,
    },
  ).catch(async (err) => {
    await usage.fail(err);
    throw err;
  });
  const { result, dep, group, alias, release } = routed;
  let reported: Partial<TokenUsage> = {};
  let text = "";
  let last: JsonMap | null = null;
  return relaySse(result, {
    map: (json) => {
      if (asRecord(json.usage)) reported = usageFromUnknown(json.usage, json);
      if (typeof json.delta === "string") text += json.delta;
      else if (typeof json.text === "string") text = json.text;
      last = json;
      return json;
    },
    onEnd: async (failure, cancelled) => {
      release();
      const hungUp = cancelled || Boolean(input.req.signal?.aborted);
      if (failure && !hungUp) {
        await usage.fail(failure);
        return;
      }
      const hit: ProxyFirstResult = {
        status: 200,
        json: null,
        raw: new Uint8Array(),
        contentType: "text/event-stream",
        depId: dep.id,
        alias,
        dep,
        group,
      };
      const response = text ? { text } : last;
      const measure = streamedMeasure(input.operation, input.measure, last, text, reported);
      await (hungUp ? usage.cancelled(hit, measure, response, reported) : usage.ok(hit, measure, response, reported));
    },
  });
}
