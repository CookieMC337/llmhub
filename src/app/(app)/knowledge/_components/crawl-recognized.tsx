"use client";

import { Alert, Button, Card, Chip } from "@heroui/react";
import { FileText, Globe, Map as MapIcon, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import type { CrawlMode, CrawlPreview } from "@/types/knowledge-crawl";

type Notice = { id: string; status: "warning" | "danger" | "default"; text: string };

function healthy(preview: CrawlPreview, mode: CrawlMode): boolean {
  if (!preview.startAllowed || preview.loginWall || preview.noindex) return false;
  if (mode === "sitemap") return Boolean(preview.sitemapUrl);
  return preview.status !== null && preview.status >= 200 && preview.status < 300 && preview.contentKind !== "unsupported";
}

export function CrawlRecognizedCard({
  preview,
  mode,
  stale,
  pending,
  onChange,
  onRecheck,
}: {
  preview: CrawlPreview;
  mode: CrawlMode;
  stale: boolean;
  pending: boolean;
  onChange: () => void;
  onRecheck: () => void;
}) {
  const t = useTranslations("KnowledgeCrawl.recognized");
  const icon = mode === "sitemap" ? MapIcon : mode === "single" ? FileText : Globe;
  const pages = mode === "sitemap" ? preview.matchedCount : preview.estimatedPages;

  return (
    <Card variant="secondary">
      <div className="flex flex-wrap items-center gap-3">
        <IconTile icon={icon} tone={healthy(preview, mode) ? "success" : "warning"} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium break-words text-foreground">{preview.title || preview.host}</p>
          <p className="text-xs break-all text-muted">{preview.url}</p>
        </div>
        <Button size="sm" variant="ghost" isDisabled={pending} onPress={onChange}>
          {t("change")}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Chip size="sm" variant="soft" color={preview.robots === "unreachable" ? "warning" : "default"}>
          {t("robots", { state: preview.robots })}
        </Chip>
        {mode !== "single" ? (
          <Chip size="sm" variant="soft" color={preview.sitemapUrl ? "success" : "default"}>
            {t("sitemap", { found: String(Boolean(preview.sitemapUrl)) })}
          </Chip>
        ) : null}
        {mode !== "single" && pages !== null ? (
          <Chip size="sm" variant="soft">
            {t("pages", { count: pages })}
          </Chip>
        ) : null}
        {mode === "site" ? (
          <Chip size="sm" variant="soft">
            {t("links", { count: preview.matchedCount })}
          </Chip>
        ) : null}
        {mode === "single" && preview.contentKind ? (
          <Chip size="sm" variant="soft" color={preview.contentKind === "unsupported" ? "warning" : "success"}>
            {t("kind", { kind: preview.contentKind })}
          </Chip>
        ) : null}
      </div>
      {mode !== "single" && (preview.matched.length > 0 || preview.excluded.length > 0) ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <SampleList title={t("matched", { count: preview.matchedCount })} urls={preview.matched} />
          <SampleList title={t("excluded", { count: preview.excludedCount })} urls={preview.excluded} />
        </div>
      ) : null}
      {stale ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted">{t("stale")}</p>
          <Button size="sm" variant="secondary" isPending={pending} onPress={onRecheck}>
            <RefreshCw size={14} aria-hidden />
            {t("recheck")}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

function SampleList({ title, urls }: { title: string; urls: string[] }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-medium text-muted">{title}</p>
      <ul className="space-y-0.5">
        {urls.map((url) => (
          <li key={url} className="text-xs break-all text-foreground">
            {url}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CrawlNotices({ preview, mode, maxUrls }: { preview: CrawlPreview; mode: CrawlMode; maxUrls: number }) {
  const t = useTranslations("KnowledgeCrawl.notices");
  const notices: Notice[] = [];
  if (!preview.startAllowed) notices.push({ id: "robots", status: "danger", text: t("robotsBlocked") });
  if (preview.loginWall) notices.push({ id: "login", status: "warning", text: t("loginWall") });
  if (preview.noindex) notices.push({ id: "noindex", status: "warning", text: t("noindex") });
  if (mode !== "sitemap" && preview.status !== null && (preview.status < 200 || preview.status >= 300)) {
    notices.push({ id: "status", status: "warning", text: t("status", { status: preview.status }) });
  }
  if (mode === "single" && preview.contentKind === "unsupported") notices.push({ id: "kind", status: "warning", text: t("unsupported") });
  if (mode === "sitemap" && !preview.sitemapUrl) notices.push({ id: "sitemap", status: "danger", text: t("noSitemap") });
  if (mode !== "single" && preview.truncated) {
    notices.push({
      id: "limit",
      status: "warning",
      text: t("truncated", { found: preview.estimatedPages ?? preview.matchedCount, limit: maxUrls }),
    });
  }
  if (!notices.length) return null;
  return (
    <div className="space-y-2">
      {notices.map((notice) => (
        <Alert key={notice.id} status={notice.status}>
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{notice.text}</Alert.Description>
          </Alert.Content>
        </Alert>
      ))}
    </div>
  );
}
