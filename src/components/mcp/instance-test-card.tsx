"use client";

import { Card } from "@heroui/react";
import { PlugZap, TriangleAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import type { McpInstanceTestResult } from "@/types/mcp";

export default function InstanceTestCard({ result, name }: { result: McpInstanceTestResult; name: string }) {
  const t = useTranslations("Mcp");
  const format = useFormatter();
  const when = format.dateTime(new Date(result.checkedAt), { timeStyle: "short" });
  return (
    <Card variant="secondary" role="status">
      <Card.Content className="items-start gap-3">
        <IconTile icon={result.connected ? PlugZap : TriangleAlert} tone={result.connected ? "success" : "danger"} size="sm" />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium break-words text-foreground">
            {result.connected
              ? t("instances.test.ok", { name: result.serverName || name, count: result.tools.length })
              : t("instances.test.failed", { name })}
          </p>
          <p className={result.connected ? "text-xs break-words text-muted" : "text-xs break-words text-danger"}>
            {result.connected
              ? t("instances.test.detail", { protocol: t("protocol", { era: result.era ?? "unknown", version: result.protocolVersion }), when })
              : t("errors.code", { code: result.error })}
          </p>
        </div>
      </Card.Content>
    </Card>
  );
}
