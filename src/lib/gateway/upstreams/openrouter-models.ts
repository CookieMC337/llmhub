import { asArray, asRecord, asString } from "@/lib/gateway/core";
import { modelMediaOf } from "@/lib/gateway/upstreams/provider-capabilities";
import type { JsonMap } from "@/types/gateway";
import type { ModelMedia } from "@/types/model-capabilities";

export const OPENROUTER_MEDIA_LISTINGS = [
  { output: "speech", listing: "audio/speech" },
  { output: "image", listing: "images" },
  { output: "video", listing: "videos" },
] as const;

function modality(list: unknown, types: readonly string[]): JsonMap | null {
  return (
    asArray(list)
      .map(asRecord)
      .find((item) => types.includes(asString(item?.type))) ?? null
  );
}

function openRouterMedia(model: JsonMap): ModelMedia | null {
  const output = modality(
    model.output_modalities,
    OPENROUTER_MEDIA_LISTINGS.map((item) => item.output),
  );
  const parameters = asRecord(output?.supported_parameters) ?? asRecord(model.supported_parameters);
  const parameter = (name: string) => asRecord(parameters?.[name]);
  const image = asRecord(modality(model.input_modalities, ["image"])?.supported_inputs);
  return modelMediaOf({
    formats: (parameter("response_format") ?? parameter("output_format"))?.values,
    sizes: parameter("size")?.values ?? model.supported_sizes,
    aspectRatios: parameter("aspect_ratio")?.values ?? model.supported_aspect_ratios,
    resolutions: parameter("resolution")?.values ?? model.supported_resolutions,
    qualities: parameter("quality")?.values ?? model.supported_qualities,
    durations: parameter("duration")?.values ?? model.supported_durations,
    frames: asRecord(image?.role)?.values ?? model.supported_frame_images,
    maxImages: parameter("n")?.max,
    maxReferences: asRecord(image?.references)?.max ?? parameter("input_references")?.max,
    speed: parameter("speed"),
    sound: model.generate_audio,
    streaming: output?.streaming ?? model.supports_streaming,
  });
}

export function openRouterMediaModels(items: readonly JsonMap[]): Map<string, ModelMedia | null> {
  return new Map(items.flatMap((item) => (asString(item.id) ? [[asString(item.id), openRouterMedia(item)] as const] : [])));
}
