import { useEffect, useMemo, useRef, useState } from "react";
import {
  liveKeyUsageOf,
  liveOutputOf,
  liveRowsOf,
  liveRunningOf,
  logLiveUrl,
  projectLiveOutput,
  retainLiveBuffer,
  sameLiveOutput,
} from "@/lib/gateway/request-logs/log-live";
import { recheckAccess } from "@/lib/auth/access-watch";
import { listenToScopedSource } from "@/lib/updates/live-source";
import { useConsoleScope } from "../../_components/console-scope";
import { scopeKey } from "../../_components/scope-state";
import { LIVE_STALE_MS, LIVE_WATCHDOG_MS } from "@/lib/updates/build-change";
import { parseJsonOrNull } from "@/lib/utils/json";
import type { LiveKeyUsage, LiveLogRows, LiveOutput, LogFilterValues, RunningRequest } from "@/types/logs";

export type LogStream = {
  connected: boolean;
  running: RunningRequest[];
  output: Record<string, LiveOutput>;
  key: LiveKeyUsage | null;
  version: number;
};

type StreamState = LogStream & { base: string | null };

const NO_RUNNING: RunningRequest[] = [];
const NO_OUTPUT: Record<string, LiveOutput> = {};

function idle(base: string | null): StreamState {
  return { base, connected: false, running: NO_RUNNING, output: NO_OUTPUT, key: null, version: 0 };
}

function laterOf(current: string | null, next: string | null): string | null {
  if (!next) return current;
  if (!current) return next;
  return Date.parse(next) > Date.parse(current) ? next : current;
}

function withSince(base: string, since: string | null): string {
  if (!since) return base;
  return `${base}${base.includes("?") ? "&" : "?"}since=${encodeURIComponent(since)}`;
}

export function useLogStream(filters: LogFilterValues | null, since: string | null, onRows: (batch: LiveLogRows) => void): LogStream {
  const { access, scope, refresh, signal } = useConsoleScope();
  const companyId = scopeKey(scope);
  const filterKey = filters ? JSON.stringify(filters) : null;
  const base = useMemo(() => (filterKey ? logLiveUrl(JSON.parse(filterKey) as LogFilterValues, null) : null), [filterKey]);
  const [state, setState] = useState<StreamState>(() => idle(base));
  const rowsListener = useRef(onRows);
  const sinceRef = useRef(since);

  useEffect(() => {
    rowsListener.current = onRows;
    sinceRef.current = laterOf(sinceRef.current, since);
  });

  useEffect(() => {
    if (!base || typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    let detach: (() => void) | null = null;
    let lastEventAt = 0;
    let retryAt = 0;
    const runningRef = { current: NO_RUNNING as RunningRequest[] };
    const bufferRef = { current: NO_OUTPUT };

    const publish = (running: RunningRequest[]) => {
      runningRef.current = running;
      const projected = projectLiveOutput(bufferRef.current, running);
      return Object.keys(projected).length ? projected : NO_OUTPUT;
    };

    const update = (patch: (current: StreamState) => Partial<StreamState> | null) =>
      setState((previous) => {
        const current = previous.base === base ? previous : idle(base);
        const next = patch(current);
        return next ? { ...current, ...next } : current;
      });

    const markOpen = () => {
      lastEventAt = Date.now();
      update((current) => (current.connected ? null : { connected: true }));
    };

    const markLost = () => {
      retryAt = Date.now() + LIVE_WATCHDOG_MS;
      bufferRef.current = NO_OUTPUT;
      const output = publish(NO_RUNNING);
      update((current) =>
        current.connected || current.key || current.running.length || Object.keys(current.output).length
          ? { connected: false, running: NO_RUNNING, output, key: null }
          : null,
      );
    };

    const close = () => {
      detach?.();
      detach = null;
      source?.close();
      source = null;
    };

    const connect = () => {
      if (signal?.aborted) return;
      close();
      lastEventAt = Date.now();
      const next = new EventSource(withSince(base, sinceRef.current));
      source = next;

      const end = () => {
        close();
        markLost();
      };
      detach = listenToScopedSource(
        next,
        {
          access,
          companyId,
          scopeChanged() {
            end();
            refresh();
          },
          open: markOpen,
          restart: end,
          expired() {
            end();
            recheckAccess();
          },
          error: markLost,
        },
        (message) => {
          message("rows", (data) => {
            const batch = liveRowsOf(parseJsonOrNull(data));
            if (!batch) return;
            for (const row of batch.rows) sinceRef.current = laterOf(sinceRef.current, row.createdAt);
            rowsListener.current(batch);
            update((current) => ({ version: current.version + 1 }));
          });
          message("running", (data) => {
            const running = liveRunningOf(parseJsonOrNull(data));
            if (!running) return;
            const items = running.items.length ? running.items : NO_RUNNING;
            bufferRef.current = retainLiveBuffer(bufferRef.current, items);
            const output = publish(items);
            update((current) => (current.running === items && sameLiveOutput(current.output, output) ? null : { running: items, output }));
          });
          message("output", (data) => {
            const parsed = liveOutputOf(parseJsonOrNull(data));
            if (!parsed) return;
            const known = runningRef.current.find((item) => item.id === parsed.id);
            if (known && known.output !== "live") return;
            bufferRef.current = {
              ...bufferRef.current,
              [parsed.id]: { entries: parsed.entries, clipped: parsed.clipped },
            };
            const output = publish(runningRef.current);
            update((current) => (sameLiveOutput(current.output, output) ? null : { output }));
          });
          message("key", (data) => {
            const key = liveKeyUsageOf(parseJsonOrNull(data));
            if (key) update(() => ({ key }));
          });

          message("ping", () => undefined);
        },
      );
    };

    const hidden = () => document.visibilityState === "hidden";

    const watchdog = () => {
      if (hidden()) return;
      const now = Date.now();
      if (!source || source.readyState === EventSource.CLOSED) {
        if (now >= retryAt) connect();
        return;
      }
      if (now - lastEventAt > LIVE_STALE_MS) {
        markLost();
        connect();
      }
    };

    const visibility = () => {
      if (!hidden()) {
        if (!source || source.readyState === EventSource.CLOSED) connect();
        return;
      }
      close();
      markLost();
    };

    signal?.addEventListener("abort", close, { once: true });
    if (!hidden()) connect();
    const timer = setInterval(watchdog, LIVE_WATCHDOG_MS);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      signal?.removeEventListener("abort", close);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
      close();
    };
  }, [base, access, companyId, refresh, signal]);

  return state.base === base ? state : idle(base);
}
