"use client";

import { Chip } from "@heroui/react";
import {
  AudioLines,
  Binary,
  Brain,
  Captions,
  Clapperboard,
  Eye,
  Image,
  ListOrdered,
  MessageSquareText,
  Scale,
  Volume2,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { Capability, ModelCapabilities } from "@/types/model-capabilities";

const ICONS: Readonly<Record<Capability, LucideIcon>> = {
  text: MessageSquareText,
  vision: Eye,
  tools: Wrench,
  reasoning: Brain,
  image: Image,
  video: Clapperboard,
  speech: Volume2,
  audio: AudioLines,
  transcription: Captions,
  embedding: Binary,
  rerank: ListOrdered,
  decisions: Scale,
};

export default function CapabilityBadges({ capabilities, className = "" }: { capabilities: ModelCapabilities | null; className?: string }) {
  const t = useTranslations("ModelCatalog.capabilities");
  const format = useFormatter();
  if (!capabilities || capabilities.reported.length + capabilities.guessed.length === 0) return null;
  const { reported, guessed } = capabilities;
  return (
    <span className={`flex min-w-0 flex-wrap items-center gap-1.5 ${className}`}>
      {reported.map((capability) => {
        const Icon = ICONS[capability];
        return (
          <Chip key={capability} size="sm" variant="soft" className="whitespace-nowrap">
            <Icon size={14} aria-hidden />
            <Chip.Label>{t("name", { capability })}</Chip.Label>
          </Chip>
        );
      })}
      {guessed.length ? (
        <span className="text-xs text-muted">
          {t("guessed", {
            list: format.list(
              guessed.map((capability) => t("name", { capability })),
              { type: "unit" },
            ),
          })}
        </span>
      ) : null}
    </span>
  );
}
