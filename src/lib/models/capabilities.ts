import { chatModelCapabilities } from "@/lib/chat/model-capabilities";
import { mediaSpecFor } from "@/lib/gateway/media/media-models";
import { modelRole } from "@/lib/models/model-role";
import type { MediaModality, MediaOperation } from "@/types/media";
import type {
  Capability,
  CapabilityEvidence,
  CapabilityFlags,
  ModelCapabilities,
  ModelDetails,
  ModelMedia,
  PublicCapabilities,
} from "@/types/model-capabilities";

export const CAPABILITIES = [
  "text",
  "vision",
  "tools",
  "reasoning",
  "image",
  "video",
  "speech",
  "audio",
  "transcription",
  "embedding",
  "rerank",
  "decisions",
] as const;

const OUTPUT_CAPABILITIES: Readonly<Record<string, Capability>> = {
  text: "text",
  image: "image",
  video: "video",
  speech: "speech",
  audio: "audio",
  transcription: "transcription",
  embedding: "embedding",
  embeddings: "embedding",
  rerank: "rerank",
  decisions: "decisions",
};
const MEDIA_CAPABILITIES: ReadonlySet<Capability> = new Set(["image", "video", "speech", "audio", "transcription"]);
const OPERATION_CAPABILITIES: Readonly<Record<MediaOperation, Capability>> = {
  "image.generation": "image",
  "image.edit": "image",
  "image.variation": "image",
  "audio.speech": "speech",
  "audio.transcription": "transcription",
  "audio.translation": "transcription",
  "video.generation": "video",
  "video.remix": "video",
};
const MEDIA_NAMES: readonly (readonly [RegExp, Capability])[] = [
  [/whisper|transcri/, "transcription"],
  [/(?:^|[^a-z])tts(?:[^a-z]|$)/, "speech"],
  [/video|(?:^|[^a-z])(?:veo|sora|kling|seedance|hailuo)(?:[^a-z]|$)/, "video"],
  [/image|dall-e|stable-diffusion|sdxl|(?:^|[^a-z])(?:imagen|flux|seedream|recraft|ideogram)(?:[^a-z]|$)/, "image"],
];
const MODALITY_ORDER: readonly MediaModality[] = ["image", "audio", "video"];
const MODALITY_OUTPUTS: Readonly<Record<MediaModality, readonly string[]>> = {
  image: ["image"],
  audio: ["audio", "speech", "transcription"],
  video: ["video"],
};
const PLAIN_OUTPUTS: Readonly<Record<string, string>> = { speech: "audio", transcription: "text" };
const VOICE_SAMPLE = 12;

export function outputModality(outputs: readonly string[]): MediaModality | null {
  const talks = outputs.includes("audio") && outputs.includes("text");
  return (
    MODALITY_ORDER.find((item) => !(item === "audio" && talks) && MODALITY_OUTPUTS[item].some((output) => outputs.includes(output))) ?? null
  );
}

export function plainOutputs(outputs: readonly string[]): string[] {
  return [...new Set(outputs.map((output) => PLAIN_OUTPUTS[output] ?? output))];
}

export function reportedCapabilities(model: CapabilityEvidence): CapabilityFlags {
  const flags: CapabilityFlags = {};
  const { inputModalities: inputs, outputModalities: outputs, parameters } = model;
  const produced = new Set((outputs ?? []).flatMap((output) => OUTPUT_CAPABILITIES[output] ?? []));
  if (produced.size) for (const capability of Object.values(OUTPUT_CAPABILITIES)) flags[capability] = produced.has(capability);
  if (inputs?.length) {
    const answers = !produced.size || [...produced].some((capability) => !MEDIA_CAPABILITIES.has(capability));
    flags.vision = answers && inputs.includes("image");
  }
  if (parameters) {
    flags.tools = parameters.includes("tools");
    flags.reasoning = parameters.includes("reasoning");
  }
  return { ...flags, ...model.features };
}

function mediaByName(names: readonly string[]): Capability[] {
  const folded = names.join(" ").toLowerCase();
  const hit = MEDIA_NAMES.find(([pattern]) => pattern.test(folded));
  return hit ? [hit[1]] : [];
}

function capabilitiesByName(names: readonly string[]): ReadonlySet<Capability> {
  const spec = mediaSpecFor(names);
  if (spec) return new Set(spec.operations.map((operation) => OPERATION_CAPABILITIES[operation]));
  const role = modelRole(names);
  if (role === "embedding" || role === "rerank") return new Set([role]);
  if (role === "media") return new Set(mediaByName(names));
  if (role !== "chat") return new Set();
  const { vision, tools, reasoning } = chatModelCapabilities(names);
  const known: Capability[] = [
    ...(vision ? ["vision" as const] : []),
    ...(tools ? ["tools" as const] : []),
    ...(reasoning ? ["reasoning" as const] : []),
  ];
  return new Set(known.length ? ["text", ...known] : []);
}

export function modelCapabilities(models: readonly CapabilityFlags[], names: readonly string[]): ModelCapabilities {
  const named = capabilitiesByName(names);
  const verdict = (capability: Capability) => {
    const answers = models.flatMap((model) => model[capability] ?? []);
    return answers.length ? answers.every(Boolean) : null;
  };
  return {
    reported: CAPABILITIES.filter((capability) => verdict(capability) === true),
    guessed: CAPABILITIES.filter((capability) => verdict(capability) === null && named.has(capability)),
  };
}

function shared<T>(lists: readonly (readonly T[] | undefined)[]): T[] {
  const [first = [], ...others] = lists.filter((list) => list !== undefined);
  return first.filter((item) => others.every((list) => list.includes(item)));
}

function sharedMedia(all: readonly ModelMedia[]): ModelMedia {
  const [first = {}, ...others] = all;
  if (!others.length) return first;
  const list = <T>(pick: (media: ModelMedia) => T[] | undefined) => shared(all.map(pick));
  const least = (pick: (media: ModelMedia) => number | undefined) => {
    const known = all.flatMap((media) => pick(media) ?? []);
    return known.length ? Math.min(...known) : undefined;
  };
  const always = (pick: (media: ModelMedia) => boolean | undefined) => {
    const known = all.flatMap((media) => pick(media) ?? []);
    return known.length ? known.every(Boolean) : undefined;
  };
  const speeds = all.flatMap((media) => media.speed ?? []);
  const speed = { min: Math.max(...speeds.map((range) => range.min)), max: Math.min(...speeds.map((range) => range.max)) };
  return {
    formats: list((media) => media.formats),
    sizes: list((media) => media.sizes),
    aspectRatios: list((media) => media.aspectRatios),
    resolutions: list((media) => media.resolutions),
    qualities: list((media) => media.qualities),
    durations: list((media) => media.durations),
    frames: list((media) => media.frames),
    maxImages: least((media) => media.maxImages),
    maxReferences: least((media) => media.maxReferences),
    ...(speeds.length && speed.min <= speed.max ? { speed } : {}),
    sound: always((media) => media.sound),
    streaming: always((media) => media.streaming),
  };
}

export function modelDetails(models: readonly CapabilityEvidence[], names: readonly string[]): ModelDetails | null {
  const inputs = shared(models.map((model) => model.inputModalities));
  const voices = shared(models.map((model) => model.voices));
  const media = models.flatMap((model) => model.media ?? []);
  if (inputs.length || voices.length || media.length) {
    return { source: "provider", inputs, voices: voices.slice(0, VOICE_SAMPLE), voiceCount: voices.length, media: sharedMedia(media) };
  }
  const known = mediaSpecFor(names)?.capabilities;
  if (!known) return null;
  return {
    source: "registry",
    inputs: known.inputs,
    voices: known.voices.slice(0, VOICE_SAMPLE),
    voiceCount: known.voices.length,
    media: {
      formats: known.formats,
      sizes: known.sizes,
      resolutions: known.resolutions,
      qualities: known.qualities,
      durations: known.durations,
      ...(known.maxImages ? { maxImages: known.maxImages } : {}),
    },
  };
}

export function publicCapabilities(models: readonly CapabilityEvidence[]): PublicCapabilities | null {
  const inputs = shared(models.map((model) => model.inputModalities));
  const outputs = shared(models.map((model) => model.outputModalities));
  const voices = shared(models.map((model) => model.voices));
  const parameters = models.some((model) => model.parameters) ? shared(models.map((model) => model.parameters)) : null;
  return inputs.length || outputs.length || voices.length || parameters ? { inputs, outputs, parameters, voices } : null;
}
