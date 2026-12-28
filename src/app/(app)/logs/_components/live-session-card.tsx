"use client";

import { Button, Card, Chip } from "@heroui/react";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import type { LiveBoardTile, LogSessionRef } from "@/types/logs";
import LiveOutputView from "./live-output";
import { RunningRow } from "./running-requests";
import { agentIcon, shortId } from "./session-cells";
import { useSessionFormat } from "./session-format";

export default function LiveSessionCard({
  tile,
  now,
  keyLabel,
  onOpen,
}: {
  tile: LiveBoardTile;
  now: number;
  keyLabel: string;
  onOpen: (ref: LogSessionRef) => void;
}) {
  const t = useTranslations("Logs.live.board");
  const tLive = useTranslations("Logs.live");
  const tSessions = useTranslations("Logs.sessions");
  const session = useSessionFormat();
  const generating = tile.idleSinceMs === null;
  const answered = tile.last?.output ? tile.last : null;

  return (
    <Card className="min-w-0">
      <div className="flex min-w-0 items-start gap-3">
        <IconTile icon={agentIcon(tile.agent)} tone={generating ? "success" : "neutral"} size="sm" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-foreground">{tile.sessionId ? session.title(tile.agent) : t("apiRequest")}</span>
            <Chip size="sm" variant="soft" color={generating ? "success" : "default"}>
              {t("state", { state: generating ? "generating" : "waiting" })}
            </Chip>
          </div>
          {tile.sessionId ? (
            <code title={tile.sessionId} className="block font-mono text-xs text-muted">
              {shortId(tile.sessionId)}
            </code>
          ) : null}
          {keyLabel ? <span className="block text-xs break-words text-muted">{keyLabel}</span> : null}
        </div>
        {tile.sessionId ? (
          <Button
            isIconOnly
            size="sm"
            variant="ghost"
            aria-label={tSessions("open", { session: tile.sessionId })}
            onPress={() => onOpen({ sessionId: tile.sessionId, keyId: tile.keyId, userId: tile.userId })}
          >
            <ChevronRight size={14} aria-hidden />
          </Button>
        ) : null}
      </div>
      {generating ? (
        <ul className="space-y-3">
          {tile.requests.map((item) => (
            <RunningRow
              key={item.request.id}
              item={item.request}
              output={item.output ?? undefined}
              duration={session.duration(now - Date.parse(item.request.startedAt))}
            />
          ))}
        </ul>
      ) : answered?.output ? (
        <div className="space-y-2">
          <p className="text-xs text-muted">{t("lastOutput", { model: answered.request.model || tLive("unknownModel") })}</p>
          <LiveOutputView output={answered.output} />
        </div>
      ) : null}
    </Card>
  );
}
