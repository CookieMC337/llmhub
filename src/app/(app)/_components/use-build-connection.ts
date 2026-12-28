import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { recheckAccess } from "@/lib/auth/access-watch";
import {
  clearLiveScope,
  liveTopicValue,
  onWantedLiveTopics,
  recordFallbackPoll,
  setLiveLink,
  wantedLiveTopics,
} from "@/lib/updates/live-client";
import { liveUrl } from "@/lib/updates/live-events";
import { listenToLiveSource } from "@/lib/updates/live-source";
import {
  buildInfoOf,
  checkDue,
  FOCUS_CHECK_GAP_MS,
  healthOf,
  LIVE_STALE_MS,
  LIVE_URL,
  LIVE_WATCHDOG_MS,
  VERSION_POLL_MS,
} from "@/lib/updates/build-change";
import type { BuildInfo, LiveLink, LiveStatus, UpdaterView } from "@/types/updates";
import { useConsoleScope } from "./console-scope";
import { scopeKey } from "./scope-state";
import { updaterActive } from "./updater-history-view";

const RECONNECT_SLOW_MS = 30_000;
const RECONNECT_FAST_FOR_MS = 2 * 60_000;
const PROBE_GAP_MS = 10_000;
const TOPICS_SETTLE_MS = 300;

async function fetchServedBuild(scope: AbortSignal | null): Promise<BuildInfo | null> {
  try {
    const timeout = AbortSignal.timeout(PROBE_GAP_MS);
    const signal = scope ? AbortSignal.any([scope, timeout]) : timeout;
    const res = await fetch("/internal-api/version", { cache: "no-store", signal });
    return res.ok ? buildInfoOf(await res.json()) : null;
  } catch {
    return null;
  }
}

export function useBuildConnection(announce: (info: BuildInfo) => void) {
  const { access, scope, signal, refresh } = useConsoleScope();
  const companyId = scopeKey(scope);
  const [link, setLink] = useState<LiveLink>("connecting");
  const [lostAt, setLostAt] = useState<number | null>(null);
  const [restartAt, setRestartAt] = useState<number | null>(null);
  const [clock, setClock] = useState(0);
  const [reachable, setReachable] = useState<boolean | null>(null);
  const [live, setLive] = useState<LiveStatus | null>(null);
  const [checking, start] = useTransition();
  const reconnect = useRef<(() => void) | null>(null);
  const watchingRun = useRef(false);

  const check = useCallback(() => {
    start(async () => {
      const info = await fetchServedBuild(signal);
      if (signal?.aborted) return;
      setReachable(Boolean(info));
      if (!info) return;
      announce(info);
      reconnect.current?.();
    });
  }, [announce, signal]);

  const setUpdater = useCallback((view: UpdaterView | null) => {
    setLive((current) => (current ? { ...current, updater: view } : current));
  }, []);

  const updater = live?.updater ?? null;
  const runWatched = Boolean(live?.updating || updater?.pending === "update" || (updater && updaterActive(updater)));
  useEffect(() => {
    watchingRun.current = runWatched;
  }, [runWatched]);

  useEffect(() => {
    if (signal?.aborted) return;
    const controller = new AbortController();
    const lifetime = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    if (typeof EventSource === "undefined") {
      setLiveLink("unsupported");
      let lastPollAt = 0;
      const poll = () => {
        if (lifetime.aborted || document.visibilityState === "hidden") return;
        lastPollAt = Date.now();
        recordFallbackPoll("version");
        void fetchServedBuild(lifetime).then((info) => {
          if (lifetime.aborted) return;
          const now = Date.now();
          setReachable(Boolean(info));
          setLink(info ? "open" : "lost");
          if (!info) {
            setLostAt((current) => current ?? now);
            setClock(now);
            return;
          }
          setLostAt(null);
          announce(info);
        });
      };
      const resume = () => {
        if (checkDue(lastPollAt, Date.now(), FOCUS_CHECK_GAP_MS)) poll();
      };
      poll();
      const timer = setInterval(poll, VERSION_POLL_MS);
      window.addEventListener("focus", resume);
      document.addEventListener("visibilitychange", resume);
      return () => {
        controller.abort();
        clearInterval(timer);
        window.removeEventListener("focus", resume);
        document.removeEventListener("visibilitychange", resume);
      };
    }

    let source: EventSource | null = null;
    let detach: (() => void) | null = null;
    let lastEventAt = 0;
    let lostSince: number | null = null;
    let lastProbeAt = 0;
    let retryAt = 0;
    let connectedTopics = "";
    let topicsTimer: ReturnType<typeof setTimeout> | undefined;

    const probe = (now: number) => {
      lastProbeAt = now;
      recordFallbackPoll("version");
      void fetchServedBuild(lifetime).then((info) => {
        if (!lifetime.aborted && lostSince !== null && lastProbeAt === now) setReachable(Boolean(info));
      });
    };

    const markLost = () => {
      if (lostSince !== null) return;
      const now = Date.now();
      lostSince = now;
      setLink("lost");
      setLiveLink("lost");
      setLostAt(now);
      setClock(now);
      probe(now);
    };

    const markOpen = () => {
      lastEventAt = Date.now();
      lostSince = null;
      setLostAt(null);
      setRestartAt(null);
      setLink("open");
      setLiveLink("open");
      setReachable(true);
    };

    const disconnect = () => {
      detach?.();
      detach = null;
      source?.close();
      source = null;
    };

    const invalidate = () => {
      disconnect();
      clearTimeout(topicsTimer);
      clearLiveScope();
      setLive(null);
      setLostAt(null);
      setRestartAt(null);
      setReachable(null);
      setLink("connecting");
    };

    const connect = () => {
      if (lifetime.aborted) return;
      disconnect();
      lastEventAt = Date.now();
      const slow = lostSince !== null && lastEventAt - lostSince > RECONNECT_FAST_FOR_MS;
      retryAt = lastEventAt + (slow ? RECONNECT_SLOW_MS : LIVE_WATCHDOG_MS);
      const topics = wantedLiveTopics();
      connectedTopics = topics.join(",");
      source = new EventSource(liveUrl(LIVE_URL, topics));
      detach = listenToLiveSource(source, {
        access,
        companyId,
        scopeChanged() {
          invalidate();
          refresh();
        },
        open: markOpen,
        status(payload) {
          setLive(payload);
          announce(payload.build);
        },
        restart() {
          setRestartAt((current) => current ?? Date.now());
          markLost();
        },
        expired() {
          disconnect();
          clearLiveScope();
          setLive(null);
          markLost();
          recheckAccess();
        },
        error() {
          markLost();
          if (source?.readyState === EventSource.CLOSED) recheckAccess();
        },
      });
    };

    const paused = () => document.visibilityState === "hidden" && !watchingRun.current;

    const closed = () => !source || source.readyState === EventSource.CLOSED;

    const ensureOpen = () => {
      if (!paused() && closed()) connect();
    };

    const watchdog = () => {
      if (lifetime.aborted) return;
      if (paused()) {
        disconnect();
        return;
      }
      const now = Date.now();
      if (lostSince !== null) {
        setClock(now);
        if (now - lastProbeAt >= PROBE_GAP_MS) probe(now);
      }
      if (closed()) {
        if (now >= retryAt) connect();
        return;
      }
      if (now - lastEventAt > LIVE_STALE_MS) {
        markLost();
        connect();
      }
    };

    const visibility = () => {
      if (paused()) disconnect();
      else if (closed()) connect();
    };

    const topicsChanged = () => {
      clearTimeout(topicsTimer);
      topicsTimer = setTimeout(() => {
        if (lifetime.aborted || paused()) return;
        const wanted = wantedLiveTopics();
        const unchanged = source && wanted.join(",") === connectedTopics;
        if (!unchanged || wanted.some((topic) => liveTopicValue(topic) === null)) connect();
      }, TOPICS_SETTLE_MS);
    };

    reconnect.current = ensureOpen;
    signal?.addEventListener("abort", invalidate, { once: true });
    if (!paused()) {
      if (wantedLiveTopics().length) connect();
      else topicsTimer = setTimeout(ensureOpen, TOPICS_SETTLE_MS);
    }
    const timer = setInterval(watchdog, LIVE_WATCHDOG_MS);
    const stopTopics = onWantedLiveTopics(topicsChanged);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", ensureOpen);
    return () => {
      controller.abort();
      reconnect.current = null;
      clearInterval(timer);
      clearTimeout(topicsTimer);
      stopTopics();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", ensureOpen);
      signal?.removeEventListener("abort", invalidate);
      disconnect();
      clearLiveScope();
    };
  }, [access, announce, companyId, refresh, signal]);

  const health = healthOf({ link, updating: live?.updating ?? false, reachable, lostAt, restartAt, now: clock });

  return { health, checking, check, live, liveConnected: link === "open", setUpdater };
}
