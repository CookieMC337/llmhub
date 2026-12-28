import { LIVE_STALE_MS } from "@/lib/updates/build-change";
import { applyLiveEvent, LIVE_TOPICS } from "@/lib/updates/live-events";
import type { LiveTopic, LiveTopicValues } from "@/types/live";
import type { LiveLink } from "@/types/updates";

type LiveDiagnostics = {
  link: LiveLink | "unsupported";
  lastUsageAt: number | null;
  lastHeartbeatAt: number | null;
  heartbeatDelayMs: number | null;
  disconnects: number;
  lastDisconnectAt: number | null;
  lastOverviewPollAt: number | null;
  lastVersionPollAt: number | null;
};

const initialDiagnostics: LiveDiagnostics = {
  link: "connecting",
  lastUsageAt: null,
  lastHeartbeatAt: null,
  heartbeatDelayMs: null,
  disconnects: 0,
  lastDisconnectAt: null,
  lastOverviewPollAt: null,
  lastVersionPollAt: null,
};

type LiveStore = {
  subscriptions: Map<LiveTopic, Set<() => void>>;
  values: Partial<{ [T in LiveTopic]: LiveTopicValues[T] }>;
  listeners: Set<() => void>;
  topicListeners: Set<() => void>;
  diagnostics: LiveDiagnostics;
};

const store: LiveStore = {
  subscriptions: new Map(),
  values: {},
  listeners: new Set(),
  topicListeners: new Set(),
  diagnostics: initialDiagnostics,
};

function emit(): void {
  for (const listener of [...store.listeners]) listener();
}

function topicsChanged(): void {
  for (const listener of [...store.topicListeners]) listener();
}

export function wantedLiveTopics(): LiveTopic[] {
  return LIVE_TOPICS.filter((topic) => store.subscriptions.has(topic));
}

export function onWantedLiveTopics(listener: () => void): () => void {
  store.topicListeners.add(listener);
  return () => {
    store.topicListeners.delete(listener);
  };
}

export function watchLiveTopic(topic: LiveTopic, onChange: () => void): () => void {
  const subscribers = store.subscriptions.get(topic) ?? new Set<() => void>();
  const notify = () => onChange();
  subscribers.add(notify);
  if (subscribers.size === 1) {
    store.subscriptions.set(topic, subscribers);
    topicsChanged();
  }
  return () => {
    if (!subscribers.delete(notify) || subscribers.size) return;
    store.subscriptions.delete(topic);
    delete store.values[topic];
    topicsChanged();
  };
}

export function liveTopicValue<T extends LiveTopic>(topic: T): LiveTopicValues[T] | null {
  return (store.values[topic] as LiveTopicValues[T] | undefined) ?? null;
}

export function receiveLiveEvent<T extends LiveTopic>(topic: T, data: unknown): void {
  const subscribers = store.subscriptions.get(topic);
  if (!subscribers) return;
  const previous = liveTopicValue(topic);
  const next = applyLiveEvent(topic, previous, data);
  if (next === previous) return;
  if (next === null) delete store.values[topic];
  else (store.values as Record<LiveTopic, unknown>)[topic] = next;
  if (topic === "usage") updateDiagnostics({ lastUsageAt: next ? Date.now() : null });
  for (const listener of [...subscribers]) listener();
}

export function clearLiveScope(): void {
  const previous = store.values;
  store.values = {};
  updateDiagnostics({ link: "connecting", lastUsageAt: null, lastOverviewPollAt: null, lastHeartbeatAt: null, heartbeatDelayMs: null });
  for (const topic of LIVE_TOPICS) {
    if (previous[topic]) {
      for (const listener of [...(store.subscriptions.get(topic) ?? [])]) listener();
    }
  }
}

export function liveLink(): LiveDiagnostics["link"] {
  return store.diagnostics.link;
}

export function liveDiagnostics(): LiveDiagnostics {
  return store.diagnostics;
}

export function serverLiveDiagnostics(): LiveDiagnostics {
  return initialDiagnostics;
}

function updateDiagnostics(patch: Partial<LiveDiagnostics>): void {
  store.diagnostics = { ...store.diagnostics, ...patch };
  emit();
}

export function setLiveLink(link: LiveDiagnostics["link"]): void {
  const previous = store.diagnostics;
  if (previous.link === link) return;
  if (link === "lost" && previous.link === "open") {
    updateDiagnostics({ link, disconnects: previous.disconnects + 1, lastDisconnectAt: Date.now() });
  } else {
    updateDiagnostics({ link });
  }
}

export function recordFallbackPoll(target: "overview" | "version"): void {
  const now = Date.now();
  updateDiagnostics(target === "overview" ? { lastOverviewPollAt: now } : { lastVersionPollAt: now });
}

export function watchLiveLink(onChange: () => void): () => void {
  store.listeners.add(onChange);
  return () => {
    store.listeners.delete(onChange);
  };
}

const heartbeatListeners = new Set<() => void>();

export function receiveLiveHeartbeat(sentAt?: number): void {
  const now = Date.now();
  const valid = sentAt !== undefined && Number.isSafeInteger(sentAt) && sentAt > 0 && sentAt <= now;
  updateDiagnostics({ lastHeartbeatAt: now, heartbeatDelayMs: valid ? now - sentAt : null });
  for (const listener of [...heartbeatListeners]) listener();
}

export type LiveTestResult = "ok" | "heartbeatOnly" | "missingUsage" | "timeout";

export function testLiveUpdates(checkUsage: boolean, finish: (result: LiveTestResult) => void): () => void {
  const previous = liveTopicValue("usage");
  let received = false;
  let heartbeat = false;
  const stopUsage = checkUsage
    ? watchLiveTopic("usage", () => {
        const current = liveTopicValue("usage");
        received = current !== null && current !== previous;
      })
    : null;

  function stop() {
    if (!heartbeatListeners.delete(onHeartbeat)) return;
    clearTimeout(timer);
    stopUsage?.();
  }

  function onHeartbeat() {
    heartbeat = true;
    if (checkUsage && !received) return;
    stop();
    finish(checkUsage ? "ok" : "heartbeatOnly");
  }

  const timer = setTimeout(() => {
    stop();
    finish(heartbeat && !received ? "missingUsage" : "timeout");
  }, LIVE_STALE_MS);
  heartbeatListeners.add(onHeartbeat);
  return stop;
}
