"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { ModelDetails } from "@/types/model-capabilities";
import { durationRange } from "./capability-view";

const SHOWN_VALUES = 12;

export default function CapabilityDetails({ details }: { details: ModelDetails | null }) {
  const t = useTranslations("ModelCatalog.capabilities");
  const format = useFormatter();
  if (!details) return null;
  const { media } = details;

  function listed(values: readonly string[] | undefined, total = values?.length ?? 0) {
    if (!values?.length) return "";
    const shown = values.slice(0, SHOWN_VALUES);
    const more = total - shown.length;
    return format.list(more ? [...shown, t("more", { count: more })] : shown, { type: "unit" });
  }

  function duration() {
    const durations = media.durations ?? [];
    const range = durationRange(durations);
    if (range) return t("durationRange", range);
    return durations.length
      ? t("durations", {
          list: format.list(
            durations.map((seconds) => format.number(seconds)),
            { type: "unit" },
          ),
        })
      : "";
  }

  const facts = [
    { fact: "inputs", value: listed(details.inputs.map((input) => t("input", { input }))) },
    { fact: "voices", value: listed(details.voices, details.voiceCount) },
    { fact: "speed", value: media.speed ? t("speedRange", media.speed) : "" },
    { fact: "formats", value: listed(media.formats) },
    { fact: "durations", value: duration() },
    { fact: "frames", value: listed(media.frames?.map((frame) => t("frame", { frame }))) },
    { fact: "sound", value: media.sound === undefined ? "" : t("sound", { sound: String(media.sound) }) },
    { fact: "resolutions", value: listed(media.resolutions) },
    { fact: "aspectRatios", value: listed(media.aspectRatios) },
    { fact: "sizes", value: listed(media.sizes) },
    { fact: "qualities", value: listed(media.qualities) },
    { fact: "maxImages", value: media.maxImages ? format.number(media.maxImages) : "" },
    { fact: "maxReferences", value: media.maxReferences ? format.number(media.maxReferences) : "" },
  ].filter((item) => item.value);
  if (!facts.length) return null;

  return (
    <div className="space-y-2">
      <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {facts.map(({ fact, value }) => (
          <div key={fact} className="min-w-0">
            <dt className="text-xs text-muted">{t("fact", { fact })}</dt>
            <dd className="text-sm break-words text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
      {details.source === "registry" ? <p className="text-xs text-muted">{t("registry")}</p> : null}
    </div>
  );
}
