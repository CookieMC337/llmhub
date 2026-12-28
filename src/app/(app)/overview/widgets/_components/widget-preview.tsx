"use client";

import { useEffect, useState } from "react";
import { Card } from "@heroui/react";
import { useTranslations } from "next-intl";
import { frameSize } from "@/lib/embed/catalog";
import type { EmbedConfig } from "@/types/embed";
import { previewHref } from "./widget-view";

const SETTLE_MS = 400;

export default function WidgetPreview({ config }: { config: EmbedConfig }) {
  const t = useTranslations("Embed.form");
  const href = previewHref(config);
  const [shown, setShown] = useState(href);
  const { width, height } = frameSize(config);

  useEffect(() => {
    const timer = window.setTimeout(() => setShown(href), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [href]);

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">{t("preview")}</p>
        <p className="text-xs text-muted">{t("previewHint")}</p>
      </div>
      <Card variant="secondary" className="items-center">
        <div className="w-full overflow-x-auto">
          <iframe
            key={`${width}x${height}`}
            src={shown}
            title={t("preview")}
            width={width}
            height={height}
            className="mx-auto block max-w-none rounded-xl border-0"
          />
        </div>
      </Card>
    </div>
  );
}
