"use client";

import { useState } from "react";
import { Button, Card, Description, Disclosure, Input, Label, ListBox, Select, TextField } from "@heroui/react";
import { ChevronRight, Folder, FolderCheck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { LoadError, SectionLoading } from "@/components/console/page-status";
import { useActionData } from "@/lib/hooks/use-action-data";
import type { ConnectionProvider, KnowledgeConnectionView } from "@/types/knowledge";
import type { BrowseEntry } from "@/types/knowledge-sync";
import { browseKnowledgeConnectionAction } from "../_action";
import { PROVIDER_ICONS } from "./connection-meta";

export type SyncLocationValue = Record<string, string>;

type Crumb = { label: string; location: SyncLocationValue };

const MANUAL_FIELDS: Record<ConnectionProvider, readonly string[]> = {
  s3: ["bucket", "prefix"],
  webdav: ["path"],
  git: ["repo", "ref", "path"],
  google_drive: ["folderId", "driveId"],
  onedrive: ["siteId", "driveId", "folderId"],
  confluence: ["spaceKey"],
  notion: ["rootType", "rootId"],
  wikijs: ["locale", "pathPrefix"],
};

const LOCATION_KEYS = new Set(Object.values(MANUAL_FIELDS).flat().concat("label"));

export function locationOf(config: Record<string, unknown>): SyncLocationValue {
  const location: SyncLocationValue = {};
  for (const [key, value] of Object.entries(config)) if (LOCATION_KEYS.has(key) && typeof value === "string") location[key] = value;
  return location;
}

export function locationReady(connection: Pick<KnowledgeConnectionView, "provider" | "config">, location: SyncLocationValue): boolean {
  switch (connection.provider) {
    case "s3":
      return Boolean(location.bucket);
    case "git":
      return /^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(location.repo ?? "");
    case "confluence":
      return Boolean(location.spaceKey);
    case "notion":
      return (location.rootType ?? "all") === "all" || Boolean(location.rootId);
    case "onedrive":
      return connection.config.mode !== "app" || Boolean(location.siteId || location.driveId);
    default:
      return true;
  }
}

export function useLocationLabel() {
  const t = useTranslations("KnowledgeSync");
  return (provider: ConnectionProvider, location: SyncLocationValue): string => {
    const label = location.label ?? "";
    switch (provider) {
      case "s3":
        return [location.bucket, location.prefix].filter(Boolean).join("/") || t("location.unset");
      case "webdav":
        return location.path || "/";
      case "git":
        return location.repo
          ? `${location.repo}${location.ref ? `@${location.ref}` : ""}${location.path ? `/${location.path}` : ""}`
          : t("location.unset");
      case "google_drive":
      case "onedrive":
        return label || location.folderId || location.driveId || location.siteId || t("location.myDrive");
      case "confluence":
        return label || location.spaceKey || t("location.unset");
      case "notion":
        return label || t("location.notionAll");
      case "wikijs":
        return [location.locale, location.pathPrefix].filter(Boolean).join(" / ") || t("location.wikiAll");
    }
  };
}

function entryIcon(entry: BrowseEntry, provider: ConnectionProvider): LucideIcon {
  return entry.kind === "folder" ? Folder : PROVIDER_ICONS[provider];
}

export default function SyncLocation({
  connection,
  value,
  onChange,
  isDisabled,
}: {
  connection: KnowledgeConnectionView;
  value: SyncLocationValue;
  onChange: (location: SyncLocationValue) => void;
  isDisabled: boolean;
}) {
  const t = useTranslations("KnowledgeSync");
  const labelOf = useLocationLabel();
  const [trail, setTrail] = useState<Crumb[]>([]);
  const browse = useActionData(() => browseKnowledgeConnectionAction({ connectionId: connection.id, location: {} }));
  const provider = connection.provider;
  const current = trail[trail.length - 1];

  function openAt(next: Crumb[]) {
    setTrail(next);
    const location = next[next.length - 1]?.location ?? {};
    browse.reloadWith(() => browseKnowledgeConnectionAction({ connectionId: connection.id, location }));
  }

  function entryName(entry: BrowseEntry): string {
    if (entry.name) return entry.name;
    return entry.hint === "my_drive" ? t("location.myDrive") : entry.id;
  }

  function select(entry: BrowseEntry) {
    onChange({ ...entry.config, label: entry.config.label || entryName(entry) });
  }

  return (
    <div className="flex flex-col gap-4">
      <Card variant="secondary" className="flex-row items-center">
        <IconTile icon={FolderCheck} tone={locationReady(connection, value) ? "success" : "neutral"} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-muted">{t("location.selected")}</p>
          <p className="text-sm font-medium break-words text-foreground">{labelOf(provider, value)}</p>
        </div>
        {current ? (
          <Button size="sm" variant="secondary" isDisabled={isDisabled} onPress={() => onChange({ ...current.location, label: current.label })}>
            {t("location.useCurrent")}
          </Button>
        ) : null}
      </Card>
      <div className="flex flex-wrap items-center gap-1 text-sm">
        <Button size="sm" variant="ghost" isDisabled={isDisabled || !trail.length} onPress={() => openAt([])}>
          {t("location.root")}
        </Button>
        {trail.map((crumb, index) => (
          <span key={`${crumb.label}-${index}`} className="flex items-center gap-1">
            <ChevronRight size={14} className="text-muted" aria-hidden />
            <Button
              size="sm"
              variant="ghost"
              isDisabled={isDisabled || index === trail.length - 1}
              onPress={() => openAt(trail.slice(0, index + 1))}
            >
              {crumb.label}
            </Button>
          </span>
        ))}
      </div>
      {browse.error ? (
        <LoadError state={browse} />
      ) : browse.pending || !browse.data ? (
        <SectionLoading rows={4} />
      ) : browse.data.entries.length ? (
        <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
          {browse.data.entries.map((entry) => (
            <Card key={`${entry.kind}:${entry.id}`} variant="secondary" className="flex-row items-center">
              <IconTile icon={entryIcon(entry, provider)} size="sm" tone="neutral" />
              <div className="min-w-0 flex-1">
                <p className="text-sm break-words text-foreground">{entryName(entry)}</p>
                {entry.hint && entry.hint !== "my_drive" && entry.hint !== "shared_drive" ? (
                  <p className="text-xs break-words text-muted">{entry.hint}</p>
                ) : null}
              </div>
              {entry.browsable ? (
                <Button
                  size="sm"
                  variant="ghost"
                  isDisabled={isDisabled}
                  onPress={() => openAt([...trail, { label: entryName(entry), location: entry.config }])}
                >
                  {t("location.open")}
                </Button>
              ) : null}
              <Button size="sm" variant="secondary" isDisabled={isDisabled} onPress={() => select(entry)}>
                {t("location.select")}
              </Button>
            </Card>
          ))}
          {browse.data.truncated ? <p className="text-xs text-muted">{t("location.truncated")}</p> : null}
        </div>
      ) : (
        <p className="text-sm text-muted">{t("location.empty")}</p>
      )}
      <Disclosure>
        <Disclosure.Heading>
          <Disclosure.Trigger className="flex w-full items-center justify-between gap-2 text-sm text-muted">
            {t("location.manual")}
            <Disclosure.Indicator />
          </Disclosure.Trigger>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body className="grid gap-4 pt-2 sm:grid-cols-2">
            {MANUAL_FIELDS[provider].map((field) =>
              field === "rootType" ? (
                <Select
                  key={field}
                  fullWidth
                  selectedKey={value.rootType || "all"}
                  onSelectionChange={(key) => onChange({ ...value, rootType: String(key), label: "" })}
                  isDisabled={isDisabled}
                >
                  <Label>{t("location.field", { field })}</Label>
                  <Select.Trigger>
                    <Select.Value />
                    <Select.Indicator />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox aria-label={t("location.field", { field })}>
                      {["all", "page", "database"].map((option) => (
                        <ListBox.Item key={option} id={option} textValue={t("location.rootType", { type: option })}>
                          {t("location.rootType", { type: option })}
                          <ListBox.ItemIndicator />
                        </ListBox.Item>
                      ))}
                    </ListBox>
                  </Select.Popover>
                </Select>
              ) : (
                <TextField
                  key={field}
                  fullWidth
                  value={value[field] ?? ""}
                  onChange={(next) => onChange({ ...value, [field]: next, label: "" })}
                  isDisabled={isDisabled}
                >
                  <Label>{t("location.field", { field })}</Label>
                  <Input autoComplete="off" spellCheck={false} />
                  <Description>{t("location.fieldHint", { field, provider })}</Description>
                </TextField>
              ),
            )}
          </Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>
    </div>
  );
}
