import { asRecord, asString } from "@/lib/gateway/core";
import { GateError } from "@/lib/gateway/errors";
import type { JsonMap } from "@/types/gateway";

const OPENROUTER_KINDS = new Set(["openrouter", "openrouter_eu"]);
const IMAGE_PATH = /^\/(?:v1\/)?images\/(generations|edits|variations)$/;
const SPEECH_PATH = /^\/(?:v1\/)?audio\/speech$/;
const VIDEO_PATH = /^\/(?:v1\/)?videos$/;
const PIXEL_SIZE = /^(\d{2,5})x(\d{2,5})$/;
const ASPECT_RATIOS = ["1:1", "1:2", "2:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "9:21", "21:9"] as const;
const IMAGE_QUALITIES: Readonly<Record<string, string>> = { standard: "medium", hd: "high" };
const OPENAI_ONLY_IMAGE_FIELDS = ["style", "moderation", "input_fidelity", "partial_images", "image", "image[]", "images"] as const;
const SPEECH_FORMATS = ["mp3", "wav", "opus", "aac", "flac", "pcm"] as const;
const MOST_IMAGES = 10;

export const OPENROUTER_OUTPUT_MODALITIES = ["text", "decisions", "image", "audio", "speech", "transcription", "video", "rerank"] as const;

export function speaksOpenRouter(kind: string): boolean {
  return OPENROUTER_KINDS.has(kind);
}

export function openRouterPath(path: string): string {
  const image = IMAGE_PATH.exec(path);
  if (!image) return path;
  if (image[1] === "variations") {
    throw new GateError(400, "unsupported_endpoint", "OpenRouter offers no image variations; send the image to /images/edits instead");
  }
  return "/images";
}

export function openRouterTakesJson(path: string): boolean {
  return IMAGE_PATH.test(path) || VIDEO_PATH.test(path);
}

function closestRatio(width: number, height: number): string {
  const wanted = Math.log(width / height);
  const distance = (ratio: string) => {
    const [w = 1, h = 1] = ratio.split(":").map(Number);
    return Math.abs(Math.log(w / h) - wanted);
  };
  return ASPECT_RATIOS.reduce<string>((best, ratio) => (distance(ratio) < distance(best) ? ratio : best), ASPECT_RATIOS[0]);
}

function imageUrlOf(value: unknown): string {
  if (typeof value === "string") return value;
  const ref = asRecord(value);
  return asString(ref?.image_url) || asString(asRecord(ref?.image_url)?.url) || asString(ref?.url);
}

function imagePart(url: string): JsonMap {
  return { type: "image_url", image_url: { url } };
}

function sourceImages(payload: JsonMap): JsonMap[] {
  return [payload.images, payload["image[]"], payload.image]
    .flatMap((value) => (Array.isArray(value) ? value : [value]))
    .map(imageUrlOf)
    .filter(Boolean)
    .map(imagePart);
}

function imageShape(payload: JsonMap): JsonMap {
  const size = asString(payload.size).trim().toLowerCase();
  if (!size) return {};
  if (size === "auto") return { size: undefined };
  const pixels = PIXEL_SIZE.exec(size);
  const ownShape = payload.aspect_ratio !== undefined || payload.resolution !== undefined;
  if (!pixels || ownShape || asString(payload.model).startsWith("openai/")) return {};
  return { size: undefined, aspect_ratio: closestRatio(Number(pixels[1]), Number(pixels[2])) };
}

function imageCount(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  const count = Number(value);
  if (!Number.isInteger(count) || count < 1 || count > MOST_IMAGES) {
    throw new GateError(400, "invalid_request", `n must be a whole number from 1 to ${MOST_IMAGES}`, { param: "n" });
  }
  return count === 1 ? undefined : count;
}

function imageBody(payload: JsonMap): JsonMap {
  if (payload.mask !== undefined && payload.mask !== null) {
    throw new GateError(400, "unsupported_parameter", "OpenRouter accepts no image mask", { param: "mask" });
  }
  const body: JsonMap = { ...payload, ...imageShape(payload), n: imageCount(payload.n) };
  const references = sourceImages(payload);
  if (references.length && body.input_references === undefined) body.input_references = references;
  const quality = IMAGE_QUALITIES[asString(payload.quality)];
  if (quality) body.quality = quality;
  for (const field of OPENAI_ONLY_IMAGE_FIELDS) delete body[field];
  for (const [key, value] of Object.entries(body)) if (value === undefined) delete body[key];
  return body;
}

function videoBody(payload: JsonMap): JsonMap {
  const body: JsonMap = { ...payload };
  const seconds = Number(payload.seconds);
  if (payload.seconds !== undefined && payload.duration === undefined && Number.isInteger(seconds) && seconds > 0) {
    body.duration = seconds;
    delete body.seconds;
  }
  const firstFrame = imageUrlOf(payload.input_reference);
  if (firstFrame && payload.frame_images === undefined) {
    body.frame_images = [{ ...imagePart(firstFrame), frame_type: "first_frame" }];
    delete body.input_reference;
  }
  return body;
}

function speechFormat(supported: readonly string[]): string {
  if (!supported.length) return SPEECH_FORMATS[0];
  return SPEECH_FORMATS.find((format) => supported.includes(format)) ?? supported[0]!;
}

export function openRouterMediaBody(path: string, payload: JsonMap, speechFormats: readonly string[] = []): JsonMap {
  if (IMAGE_PATH.test(path)) return imageBody(payload);
  if (VIDEO_PATH.test(path)) return videoBody(payload);
  if (SPEECH_PATH.test(path) && !payload.response_format) return { ...payload, response_format: speechFormat(speechFormats) };
  return payload;
}

export async function openRouterFormBody(form: FormData): Promise<JsonMap> {
  const body: JsonMap = {};
  for (const name of new Set(form.keys())) {
    const values = await Promise.all(
      form.getAll(name).map(async (value) => {
        if (typeof value === "string") return value;
        const data = Buffer.from(await value.arrayBuffer()).toString("base64");
        return `data:${value.type || "image/png"};base64,${data}`;
      }),
    );
    body[name] = values.length === 1 ? values[0] : values;
  }
  return body;
}
