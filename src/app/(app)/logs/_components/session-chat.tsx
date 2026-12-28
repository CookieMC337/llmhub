"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Chip, Separator } from "@heroui/react";
import { ArrowDown, MessagesSquare } from "lucide-react";
import { useTranslations } from "next-intl";
import EmptyState from "@/components/console/empty-state";
import { LoadError, SectionLoading } from "@/components/console/page-status";
import { useActionData } from "@/lib/hooks/use-action-data";
import type { LogSessionRef } from "@/types/logs";
import { loadLogSessionChatAction } from "../_action";
import RunningRequests from "./running-requests";
import { ThreadSummary, ThreadTranscript } from "./session-thread";
import { indexThreads } from "./session-transcript";
import { useLiveReload } from "./use-live-reload";
import type { LogStream } from "./use-log-stream";
import { FOLLOW_SLACK_PX } from "./window-range";

function nearEnd(node: HTMLElement | null): boolean {
  if (!node) return false;
  const { bottom } = node.getBoundingClientRect();
  return bottom >= -FOLLOW_SLACK_PX && bottom <= window.innerHeight + FOLLOW_SLACK_PX;
}

export default function SessionChat({
  sessionRef,
  agent,
  active,
  stream,
  onOpenRequest,
}: {
  sessionRef: LogSessionRef;
  agent: string;
  active: boolean;
  stream: LogStream;
  onOpenRequest: (id: string) => void;
}) {
  const t = useTranslations("Logs");
  const endRef = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(false);
  const state = useActionData(
    () => loadLogSessionChatAction({ ref: sessionRef }),
    () => setFollow(nearEnd(endRef.current)),
  );
  const { data, pending, reload } = state;
  const threads = useMemo(() => (data?.canViewContent ? indexThreads(data.threads, data.mainId) : null), [data]);
  const hasTranscript = Boolean(threads?.main);
  useLiveReload(!pending && Boolean(threads), stream, reload, active);

  useEffect(() => {
    if (!hasTranscript) return;
    const onScroll = () => setFollow(nearEnd(endRef.current));
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, true);
  }, [hasTranscript]);

  useEffect(() => {
    if (!follow) return;
    endRef.current?.scrollIntoView({ block: "end" });
  }, [data, follow, stream.running, stream.output]);

  const jumpToLatest = useCallback(() => {
    setFollow(true);
    endRef.current?.scrollIntoView({ block: "end" });
  }, []);

  if (!data) {
    return state.error ? <LoadError state={state} /> : <SectionLoading shape="details" />;
  }

  if (!threads) {
    return (
      <Alert status="default">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{t("detail.noPermission")}</Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }

  const { main, others, children } = threads;
  if (!main) {
    return (
      <div className="space-y-4">
        <LoadError state={state} />
        <RunningRequests items={stream.running} outputById={stream.output} />
        <EmptyState icon={MessagesSquare} title={t("chat.empty")} description={t("chat.emptyHint")} />
      </div>
    );
  }
  const heading = main.title.trim();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <LoadError state={state} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{t("sessions.requestCount", { count: data.scanned })}</p>
        <Button size="sm" variant="secondary" onPress={jumpToLatest}>
          <ArrowDown size={14} aria-hidden />
          {t("chat.jump")}
        </Button>
      </div>
      {data.scanned < data.total ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t("chat.partial", { scanned: data.scanned, total: data.total })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {heading || others.length ? (
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="min-w-0 truncate text-sm font-semibold">{heading || t("chat.mainTitle")}</h2>
          <Chip size="sm" variant="soft">
            {t("chat.kindMain")}
          </Chip>
        </div>
      ) : null}
      <div ref={endRef} className="space-y-6">
        <ThreadTranscript thread={main} childrenByTurn={children} agent={agent} onOpen={onOpenRequest} follow={follow} />
        <RunningRequests items={stream.running} outputById={stream.output} />
      </div>
      {others.length ? (
        <section className="space-y-3" aria-label={t("chat.othersTitle", { count: others.length })}>
          <Separator />
          <h2 className="text-sm font-medium text-muted">{t("chat.othersTitle", { count: others.length })}</h2>
          {others.map((thread) => (
            <ThreadSummary key={thread.id} thread={thread} childrenByTurn={children} agent={agent} onOpen={onOpenRequest} quiet />
          ))}
        </section>
      ) : null}
    </div>
  );
}
