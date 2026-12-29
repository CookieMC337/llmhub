import { asNumber, asNumberArray, asRecord, asStringArray } from "@/lib/gateway/core";
import { CAPABILITIES } from "@/lib/models/capabilities";
import type { CapabilityEvidence, CapabilityFlags, ModelMedia } from "@/types/model-capabilities";
import type { JsonMap } from "@/types/gateway";

const PARAMETER_LIMIT = 60;
const VALUE_LIMIT = 40;
const VALUE_LENGTH = 40;
const DURATION_LIMIT = 120;
const MEDIA_LISTS = ["formats", "sizes", "aspectRatios", "resolutions", "qualities"] as const;
const MISTRAL_FLAGS = {
  text: "completion_chat",
  vision: "vision",
  tools: "function_calling",
  reasoning: "reasoning",
  speech: "audio_speech",
  transcription: "audio_transcription",
  embedding: "embedding",
} as const;
const ANTHROPIC_FLAGS = { vision: "image_input", reasoning: "thinking" } as const;

function shortList(value: unknown, limit = VALUE_LIMIT): string[] {
  const values = asStringArray(value).map((item) => item.trim());
  return [...new Set(values)].filter((item) => item && item.length <= VALUE_LENGTH).slice(0, limit);
}

function flagsFrom(read: (capability: (typeof CAPABILITIES)[number]) => unknown): CapabilityFlags | null {
  const flags: CapabilityFlags = {};
  for (const capability of CAPABILITIES) {
    const value = read(capability);
    if (typeof value === "boolean") flags[capability] = value;
  }
  return Object.keys(flags).length ? flags : null;
}

function reportedFlags(rec: JsonMap): CapabilityFlags | null {
  const capabilities = asRecord(rec.capabilities);
  const named = (names: Readonly<Record<string, string>>, capability: string) => {
    const name = names[capability];
    return name ? capabilities?.[name] : undefined;
  };
  return flagsFrom((capability) => {
    const flag = named(MISTRAL_FLAGS, capability);
    if (typeof flag === "boolean") return flag;
    const support = asRecord(named(ANTHROPIC_FLAGS, capability))?.supported;
    if (typeof support === "boolean") return support;
    if (capability !== "reasoning") return undefined;
    if (Array.isArray(rec.supported_reasoning_levels)) return rec.supported_reasoning_levels.length > 0;
    return rec.thinking;
  });
}

function capabilityFields(
  parameters: unknown,
  features: CapabilityFlags | null,
  media: ModelMedia | null,
): Pick<CapabilityEvidence, "parameters" | "features" | "media"> {
  return {
    ...(Array.isArray(parameters) ? { parameters: shortList(parameters, PARAMETER_LIMIT) } : {}),
    ...(features ? { features } : {}),
    ...(media ? { media } : {}),
  };
}

export function reportedCapabilityFields(raw: unknown) {
  const rec = asRecord(raw);
  return rec ? capabilityFields(rec.supported_parameters, reportedFlags(rec), null) : {};
}

export function storedCapabilityFields(rec: JsonMap) {
  const features = asRecord(rec.features);
  return capabilityFields(rec.parameters, features ? flagsFrom((capability) => features[capability]) : null, modelMediaOf(rec.media));
}

export function modelMediaOf(raw: unknown): ModelMedia | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const media: ModelMedia = {};
  for (const field of MEDIA_LISTS) {
    const values = shortList(rec[field]);
    if (values.length) media[field] = values;
  }
  const durations = [...new Set(asNumberArray(rec.durations))].sort((a, b) => a - b).slice(0, DURATION_LIMIT);
  if (durations.length) media.durations = durations;
  const frames = shortList(rec.frames);
  if (frames.length) media.frames = frames;
  for (const field of ["maxImages", "maxReferences"] as const) {
    const count = asNumber(rec[field]);
    if (Number.isInteger(count) && count > 0) media[field] = count;
  }
  const speed = asRecord(rec.speed);
  const [min, max] = [asNumber(speed?.min), asNumber(speed?.max)];
  if (min > 0 && max >= min) media.speed = { min, max };
  for (const field of ["sound", "streaming"] as const) {
    const value = rec[field];
    if (typeof value === "boolean") media[field] = value;
  }
  return Object.keys(media).length ? media : null;
}
