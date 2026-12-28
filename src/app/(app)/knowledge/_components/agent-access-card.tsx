"use client";

import { buttonVariants, Card } from "@heroui/react";
import { ArrowUpRight, Blocks, Bot, FileSearch, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import CopyButton from "@/components/console/copy-button";
import IconTile from "@/components/console/icon-tile";
import { Link } from "@/i18n/routing";

const PATHS: readonly { id: "mcp" | "fileSearch"; icon: LucideIcon }[] = [
  { id: "mcp", icon: Blocks },
  { id: "fileSearch", icon: FileSearch },
];

export default function AgentAccessCard({ storeId, storeName }: { storeId: string; storeName: string }) {
  const t = useTranslations("Mcp.agentAccess");
  const connect = `/mcp?connect=kb&store=${encodeURIComponent(storeId)}`;
  return (
    <Card render={(props) => <section {...props} />} aria-label={t("title")}>
      <Card.Header className="flex-row items-start gap-3">
        <IconTile icon={Bot} />
        <div className="min-w-0 flex-1">
          <Card.Title>{t("title")}</Card.Title>
          <Card.Description>{t("description", { name: storeName || storeId })}</Card.Description>
        </div>
      </Card.Header>
      <Card.Content className="space-y-3">
        <div className="flex min-w-0 items-center gap-2 rounded-xl bg-foreground/5 px-3 py-2">
          <span className="shrink-0 text-xs text-muted">{t("id")}</span>
          <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{storeId}</code>
          <CopyButton text={storeId} label={t("copyId")} />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {PATHS.map(({ id, icon }) => (
            <Card key={id} variant="secondary" className="flex-row items-start p-3">
              <IconTile icon={icon} tone="neutral" size="sm" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm font-medium text-foreground">{t("path", { path: id })}</p>
                <p className="text-sm text-muted">{t("pathBody", { path: id })}</p>
                <Link href={connect} className={buttonVariants({ size: "sm", variant: "secondary" })}>
                  {t("pathAction", { path: id })}
                  <ArrowUpRight size={14} aria-hidden />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      </Card.Content>
    </Card>
  );
}
