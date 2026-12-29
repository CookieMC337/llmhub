import { asNumber, asRecord, asString, asStringArray } from "@/lib/gateway/core";
import { storedCapabilityFields } from "@/lib/gateway/upstreams/provider-capabilities";
import type { DiscoveredModel, ModelGeneration, ModelPrice, ProviderModelPrice } from "@/types/providers";

function anyFloat(v: unknown): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

export function parsePricing(raw: unknown): ModelPrice | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  let pin = anyFloat(rec.prompt) || anyFloat(rec.input);
  let pout = anyFloat(rec.completion) || anyFloat(rec.output);
  if (pin === 0 && pout === 0) return null;
  if (pin > 0 && pin < 0.01) pin *= 1000;
  if (pout > 0 && pout < 0.01) pout *= 1000;
  return { in: pin, out: pout };
}

const GENERATION_FIELDS = ["maxOutputTokens", "thinkingLevel", "thinkingBudget"] as const;

export function generationOf(raw: unknown): ModelGeneration | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const generation: ModelGeneration = {};
  for (const field of GENERATION_FIELDS) {
    const value = asNumber(rec[field], 0);
    if (Number.isInteger(value) && value > 0) generation[field] = value;
  }
  return Object.keys(generation).length ? generation : null;
}

export function discoveredOf(v: unknown): DiscoveredModel[] {
  if (!Array.isArray(v)) return [];
  const out: DiscoveredModel[] = [];
  for (const item of v) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = asString(rec.id);
    if (!id) continue;
    const generation = generationOf(rec.generation);
    const systemOne = asRecord(rec.systemOne);
    out.push({
      id,
      name: asString(rec.name) || asString(rec.display_name) || id,
      ownedBy: asString(rec.ownedBy) || asString(rec.owned_by),
      contextLength: asNumber(rec.contextLength, asNumber(rec.context_length, 0)),
      costInputPer1k: asNumber(rec.costInputPer1k, asNumber(rec.cost_input_per_1k, 0)),
      costOutputPer1k: asNumber(rec.costOutputPer1k, asNumber(rec.cost_output_per_1k, 0)),
      priceSource: asString(rec.priceSource) || asString(rec.price_source) || "none",
      ...(systemOne ? { systemOne: { releaseDate: asString(systemOne.releaseDate), text: systemOne.text === true } } : {}),
      ...(Array.isArray(rec.serviceTiers) ? { serviceTiers: asStringArray(rec.serviceTiers) } : {}),
      ...(Array.isArray(rec.accessPrograms) ? { accessPrograms: asStringArray(rec.accessPrograms) } : {}),
      ...(Array.isArray(rec.variants) ? { variants: asStringArray(rec.variants) } : {}),
      ...(generation ? { generation } : {}),
      ...storedModalities(rec),
      ...voiceList(rec.voices),
      ...storedCapabilityFields(rec),
    });
  }
  return out;
}

const MODALITY_LIMIT = 8;

function modalityList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const list = [
    ...new Set(
      asStringArray(value)
        .map((item) => item.trim().toLowerCase())
        .filter((item) => item && item.length <= 20),
    ),
  ];
  return list.slice(0, MODALITY_LIMIT);
}

function storedModalities(rec: Record<string, unknown>): Pick<DiscoveredModel, "inputModalities" | "outputModalities"> {
  const input = modalityList(rec.inputModalities);
  const output = modalityList(rec.outputModalities);
  return { ...(input ? { inputModalities: input } : {}), ...(output ? { outputModalities: output } : {}) };
}

export function reportedModalities(raw: unknown): Pick<DiscoveredModel, "inputModalities" | "outputModalities"> {
  const rec = asRecord(raw);
  if (!rec) return {};
  const architecture = asRecord(rec.architecture);
  const input = modalityList(architecture?.input_modalities ?? rec.input_modalities);
  const output = modalityList(architecture?.output_modalities ?? rec.output_modalities);
  return { ...(input ? { inputModalities: input } : {}), ...(output ? { outputModalities: output } : {}) };
}

const VOICE_LIMIT = 1000;
const VOICE_LENGTH = 80;

function voiceList(value: unknown): Pick<DiscoveredModel, "voices"> {
  const voices = [...new Set(asStringArray(value).map((voice) => voice.trim()))].filter((voice) => voice && voice.length <= VOICE_LENGTH);
  return voices.length ? { voices: voices.slice(0, VOICE_LIMIT) } : {};
}

export function reportedVoices(raw: unknown): Pick<DiscoveredModel, "voices"> {
  return voiceList(asRecord(raw)?.supported_voices);
}

const CONTEXT_FIELDS = [
  "context_length",
  "context_window",
  "max_context_window",
  "max_context_length",
  "max_model_len",
  "max_input_tokens",
  "input_token_limit",
  "inputTokenLimit",
] as const;

function tokenCount(v: unknown): number {
  const n = Math.trunc(anyFloat(v));
  return n > 0 ? n : 0;
}

export function reportedContext(raw: unknown): number {
  const rec = asRecord(raw);
  if (!rec) return 0;
  return Math.max(0, ...CONTEXT_FIELDS.map((field) => tokenCount(rec[field])), tokenCount(asRecord(rec.top_provider)?.context_length));
}

export function catalogPricesOf(raw: unknown): ProviderModelPrice[] {
  return discoveredOf(raw)
    .filter((row) => row.priceSource === "provider" || row.costInputPer1k > 0 || row.costOutputPer1k > 0)
    .map((row) => ({
      id: row.id,
      costInput: row.costInputPer1k,
      costOutput: row.costOutputPer1k,
      priceSource: row.priceSource,
    }));
}

export function priceForUpstream(rows: ProviderModelPrice[], model: string): ProviderModelPrice | null {
  const wanted = model.trim();
  if (!wanted) return null;
  const exact = rows.find((row) => row.id === wanted);
  if (exact) return exact;
  const suffix = `/${wanted}`;
  return rows.find((row) => row.id.endsWith(suffix)) ?? null;
}
