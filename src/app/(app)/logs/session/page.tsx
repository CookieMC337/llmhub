"use client";

import { useMemo, useState } from "react";
import { Button, Tabs, useOverlayState } from "@heroui/react";
import { Activity, ArrowLeft, Download, ListFilter } from "lucide-react";
import { useTranslations } from "next-intl";
import CopyButton from "@/components/console/copy-button";
import EmptyState from "@/components/console/empty-state";
import PageHeader from "@/components/console/page-header";
import { LoadError, PageLoading } from "@/components/console/page-status";
import { useErrorToast } from "@/components/console/use-error-toast";
import { useRouter } from "@/i18n/routing";
import { logFilterParams } from "@/lib/gateway/request-logs/request-log-query";
import { useActionData } from "@/lib/hooks/use-action-data";
import { setSearchParams, useSearchString } from "@/lib/hooks/use-search-param";
import { isActionFail } from "@/lib/http/action-result";
import type { LogSessionRef, RequestLogDetail } from "@/types/logs";
import { loadLogDetailAction, loadLogSessionAction } from "../_action";
import LogDetailDialog from "../_components/log-detail-dialog";
import { NO_FILTERS } from "../_components/log-filters";
import { download, exportHref } from "../_components/log-export";
import SessionChat from "../_components/session-chat";
import { ActiveChip, useCallerLabels } from "../_components/session-cells";
import { useSessionFormat } from "../_components/session-format";
import KeyUsageCard from "../_components/key-usage-card";
import RunningRequests from "../_components/running-requests";
import SessionTrace from "../_components/session-trace";
import { useLiveReload } from "../_components/use-live-reload";
import { useLogStream } from "../_components/use-log-stream";

const VIEWS = ["chat", "requests"] as const;
const IGNORE_ROWS = () => {};
type View = (typeof VIEWS)[number];

function refOf(search: string): LogSessionRef | null {
  const params = new URLSearchParams(search);
  const sessionId = params.get("id");
  if (!sessionId) return null;
  return { sessionId, keyId: params.get("key") ?? "", userId: params.get("user") ?? "" };
}

function viewOf(search: string): View {
  const requested = new URLSearchParams(search).get("tab");
  return VIEWS.find((view) => view === requested) ?? "chat";
}

export default function LogSessionPage() {
  const t = useTranslations("Logs.sessions");
  const router = useRouter();
  const search = useSearchString();
  const sessionRef = useMemo(() => refOf(search ?? ""), [search]);

  return (
    <div>
      <Button size="sm" variant="tertiary" className="mb-4" onPress={() => router.push("/logs?tab=sessions")}>
        <ArrowLeft size={14} aria-hidden />
        {t("back")}
      </Button>
      {search === undefined ? (
        <PageLoading icon={Activity} header tabs layout="chat" />
      ) : sessionRef ? (
        <SessionDetails key={JSON.stringify(sessionRef)} sessionRef={sessionRef} view={viewOf(search)} />
      ) : (
        <EmptyState icon={Activity} title={t("missing")} description={t("missingHint")} />
      )}
    </div>
  );
}

function SessionDetails({ sessionRef, view }: { sessionRef: LogSessionRef; view: View }) {
  const t = useTranslations("Logs");
  const tSessions = useTranslations("Logs.sessions");
  const showError = useErrorToast();
  const router = useRouter();
  const session = useSessionFormat();
  const caller = useCallerLabels();
  const [detail, setDetail] = useState<RequestLogDetail | null>(null);
  const detailState = useOverlayState();
  const [changingPage, setChangingPage] = useState(false);
  const state = useActionData(
    () => loadLogSessionAction({ ref: sessionRef, page: 1 }),
    () => setChangingPage(false),
  );
  const { data, pending, reload } = state;
  const streamFilters = useMemo(
    () => ({ ...NO_FILTERS, session: sessionRef.sessionId, keyId: sessionRef.keyId, userId: sessionRef.userId }),
    [sessionRef],
  );
  const stream = useLogStream(data ? streamFilters : null, data?.session.lastAt ?? null, IGNORE_ROWS);
  useLiveReload(Boolean(data) && !pending, stream, reload, Boolean(data?.session.active));

  function changePage(page: number) {
    setChangingPage(true);
    state.reloadWith(() => loadLogSessionAction({ ref: sessionRef, page }));
  }

  function openDetail(id: string) {
    setDetail(null);
    detailState.open();
    loadLogDetailAction(id).then((res) => {
      if (isActionFail(res)) {
        detailState.close();
        showError(res.error);
        return;
      }
      setDetail(res);
    });
  }

  function showRequests() {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(logFilterParams(streamFilters))) {
      if (value !== null) params.set(key, value);
    }
    router.push(`/logs?${params.toString()}`);
  }

  if (!data) return state.error === null ? <PageLoading icon={Activity} header tabs layout="chat" /> : <LoadError state={state} />;

  const summary = data.session;

  return (
    <>
      <PageHeader
        icon={Activity}
        title={session.title(summary.agent)}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <ActiveChip active={summary.active} />
            <span>{tSessions("callerLine", { key: caller.key(summary), person: caller.person(summary) })}</span>
            <span className="flex min-w-0 items-center gap-1">
              <code className="min-w-0 font-mono text-xs break-all">{summary.sessionId}</code>
              <CopyButton text={summary.sessionId} label={tSessions("copy")} />
            </span>
          </span>
        }
        actions={
          <div className="flex gap-2">
            <Button variant="secondary" onPress={showRequests}>
              <ListFilter size={14} aria-hidden />
              {tSessions("showRequests")}
            </Button>
            <Button variant="secondary" onPress={() => download(exportHref("requests", "csv", streamFilters))}>
              <Download size={14} aria-hidden />
              {tSessions("exportRequests")}
            </Button>
          </div>
        }
      />
      <Tabs
        variant="secondary"
        selectedKey={view}
        onSelectionChange={(key) => setSearchParams({ tab: String(key) })}
        className="mb-4 max-w-full"
      >
        <Tabs.ListContainer>
          <Tabs.List aria-label={t("title")}>
            <Tabs.Tab id="chat" className="w-auto whitespace-nowrap">
              {tSessions("views.chat")}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="requests" className="w-auto whitespace-nowrap">
              {t("tabs.requests")}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
      </Tabs>
      <LoadError state={state} className="mb-4" />
      {sessionRef.keyId ? <KeyUsageCard key={sessionRef.keyId} keyId={sessionRef.keyId} stream={stream} className="mb-4" /> : null}
      {view === "chat" ? (
        <SessionChat sessionRef={sessionRef} agent={summary.agent} active={summary.active} stream={stream} onOpenRequest={openDetail} />
      ) : (
        <>
          <RunningRequests items={stream.running} outputById={stream.output} className="mb-4" />
          <SessionTrace data={data} pending={changingPage} onPage={changePage} onOpenRequest={openDetail} />
        </>
      )}
      <LogDetailDialog
        state={detailState}
        detail={detail}
        onExport={(format) => {
          if (detail) download(`/internal-api/logs/${encodeURIComponent(detail.id)}/export?format=${format}`);
        }}
      />
    </>
  );
}
