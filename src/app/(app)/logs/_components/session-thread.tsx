import { useMemo, useState } from "react";
import { Alert, Button, Card, Chip, Disclosure, Separator } from "@heroui/react";
import { Bot, FileText, LifeBuoy, MessagesSquare, RefreshCw, RotateCcw, ScrollText } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { cacheHitRate } from "@/lib/usage/usage-stats";
import type { LogChatRequest, LogChatThread } from "@/types/logs";
import Markdown from "../../_components/markdown";
import { useCompactTokens } from "./session-cells";
import SessionMessage, { MessageDisclosure, PREVIEW_CHARS } from "./session-message";
import { fromUser, transcriptItems, type ThreadChildren, type TranscriptItem } from "./session-transcript";
import { WindowedList } from "./windowed-list";

const ROW_ESTIMATE_PX = 120;
const OVERSCAN_PX = 720;

type ThreadProps = {
  thread: LogChatThread;
  childrenByTurn: ThreadChildren;
  agent: string;
  onOpen: (id: string) => void;
};

function threadTitle(thread: LogChatThread, untitled: string): string {
  const title = thread.title.trim();
  if (title) return title;
  for (const turn of thread.turns) {
    for (const entry of [...turn.input, ...turn.output]) {
      if (!fromUser(entry)) continue;
      const line = entry.text.replace(/\s+/g, " ").trim();
      if (!line) continue;
      return line.length > PREVIEW_CHARS ? `${line.slice(0, PREVIEW_CHARS)}…` : line;
    }
  }
  return untitled;
}

function cachedShare(request: LogChatRequest) {
  return Math.min(1, cacheHitRate(request.cacheReadTokens, request.promptTokens));
}

function HistoryDivider({ request }: { request?: LogChatRequest }) {
  const t = useTranslations("Logs.chat");
  const rate = request ? cachedShare(request) : 0;
  const Icon = request ? RefreshCw : RotateCcw;
  return (
    <div className="flex items-center gap-3 py-1">
      <Separator className="flex-1" />
      <Chip size="sm" variant="soft" className="max-w-full">
        <Icon size={12} aria-hidden />
        {request ? t("resent", { count: request.resent, cached: String(rate > 0), rate }) : t("restart")}
      </Chip>
      <Separator className="flex-1" />
    </div>
  );
}

function RequestFooter({ request, onOpen }: { request: LogChatRequest; onOpen: (id: string) => void }) {
  const t = useTranslations("Logs");
  const tChat = useTranslations("Logs.chat");
  const format = useFormatter();
  const tokens = useCompactTokens();
  const rate = cachedShare(request);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-10 text-xs text-muted">
      <time dateTime={request.createdAt} title={format.dateTime(new Date(request.createdAt), "zoned")}>
        {format.dateTime(new Date(request.createdAt), "time")}
      </time>
      <span className="font-mono">{request.model}</span>
      <span>{t("latencyMs", { value: request.latencyMs })}</span>
      <span>{tokens(request.promptTokens, request.completionTokens)}</span>
      <span>{format.number(request.cost, "money")}</span>
      {rate > 0 ? (
        <Chip size="sm" variant="soft" color="success">
          {tChat("cached", { rate })}
        </Chip>
      ) : null}
      {request.outcome === "cache_hit" ? (
        <Chip size="sm" variant="soft" color="accent">
          {tChat("cacheHit")}
        </Chip>
      ) : null}
      {request.repeated ? (
        <Chip size="sm" variant="soft">
          {tChat("repeated")}
        </Chip>
      ) : null}
      <Button isIconOnly size="sm" variant="ghost" aria-label={t("openDetails", { model: request.model })} onPress={() => onOpen(request.id)}>
        <FileText size={14} aria-hidden />
      </Button>
    </div>
  );
}

export function ThreadTranscript({ thread, childrenByTurn, agent, onOpen, follow }: ThreadProps & { follow: boolean }) {
  const t = useTranslations("Logs.chat");
  const items = useMemo(() => transcriptItems(thread, childrenByTurn), [thread, childrenByTurn]);
  return (
    <div className="space-y-3">
      {thread.system.length ? (
        <MessageDisclosure icon={ScrollText} label={t("systemPrompt")}>
          <div className="space-y-3">
            {thread.system.map((entry, index) => (
              <Markdown key={index} text={entry.text} pii muted />
            ))}
          </div>
        </MessageDisclosure>
      ) : null}
      <WindowedList
        items={items}
        itemKey={(item) => item.key}
        estimatePx={ROW_ESTIMATE_PX}
        overscanPx={OVERSCAN_PX}
        follow={follow}
        className="flex flex-col gap-3"
        render={(item) => <TranscriptRow item={item} agent={agent} childrenByTurn={childrenByTurn} onOpen={onOpen} />}
      />
    </div>
  );
}

function TranscriptRow({ item, agent, childrenByTurn, onOpen }: Omit<ThreadProps, "thread"> & { item: TranscriptItem }) {
  if (item.type === "restart") return <HistoryDivider />;
  if (item.type === "resent") return <HistoryDivider request={item.request} />;
  if (item.type === "footer") return <RequestFooter request={item.request} onOpen={onOpen} />;
  if (item.type === "error") {
    return (
      <Alert status="danger">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{item.request.error || String(item.request.status)}</Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }
  if (item.type === "thread") {
    return (
      <div className="ml-10">
        <ThreadSummary thread={item.thread} childrenByTurn={childrenByTurn} agent={agent} onOpen={onOpen} />
      </div>
    );
  }
  return <SessionMessage entry={item.entry} avatar={item.avatar} agent={agent} />;
}

export function ThreadSummary({ thread, childrenByTurn, agent, onOpen, quiet = false }: ThreadProps & { quiet?: boolean }) {
  const t = useTranslations("Logs.chat");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const title = threadTitle(thread, t("untitled"));
  const kind = thread.kind === "subagent" ? t("kindSubagent") : thread.kind === "helper" ? t("kindHelper") : t("kindMain");
  const models = thread.models.filter(Boolean).join(", ");
  const errors = thread.stats.errors;
  return (
    <Card variant={quiet ? "tertiary" : "secondary"} className="gap-0 px-3 py-2">
      <Disclosure isExpanded={open} onExpandedChange={setOpen}>
        <Disclosure.Heading>
          <Disclosure.Trigger className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-left text-sm">
            {thread.kind === "subagent" ? (
              <Bot size={14} aria-hidden className="shrink-0 text-muted" />
            ) : thread.kind === "helper" ? (
              <LifeBuoy size={14} aria-hidden className="shrink-0 text-muted" />
            ) : (
              <MessagesSquare size={14} aria-hidden className="shrink-0 text-muted" />
            )}
            <span className="min-w-0 max-w-full truncate font-medium text-foreground sm:max-w-md">{title}</span>
            <Chip size="sm" variant="soft">
              {kind}
            </Chip>
            <span className="text-xs text-muted">{t("requests", { count: thread.stats.requests })}</span>
            {errors > 0 ? (
              <Chip size="sm" variant="soft" color="danger">
                {t("errors", { count: errors })}
              </Chip>
            ) : (
              <span className="text-xs text-muted">{t("errors", { count: errors })}</span>
            )}
            <span className="text-xs text-muted">{format.number(thread.stats.cost, "money")}</span>
            {models ? <span className="max-w-48 truncate font-mono text-xs text-muted">{models}</span> : null}
            <span className="ml-auto shrink-0">
              <Disclosure.Indicator />
            </span>
          </Disclosure.Trigger>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body className="py-3">
            {open ? <ThreadTranscript thread={thread} childrenByTurn={childrenByTurn} agent={agent} onOpen={onOpen} follow={false} /> : null}
          </Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>
    </Card>
  );
}
