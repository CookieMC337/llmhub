import { receiveAccess } from "@/lib/auth/access-watch";
import { liveAccessKeyOf, liveStatusOf } from "@/lib/updates/build-change";
import { receiveLiveEvent, receiveLiveHeartbeat } from "@/lib/updates/live-client";
import { LIVE_TOPICS } from "@/lib/updates/live-events";
import { parseJsonOrNull } from "@/lib/utils/json";
import type { LiveStatus } from "@/types/updates";

type LiveHandlers = {
  access: string;
  companyId: string | null;
  scopeChanged: () => void;
  open: () => void;
  expired: () => void;
  restart: () => void;
  error: () => void;
};

export function listenToScopedSource(
  source: EventTarget,
  handlers: LiveHandlers,
  listen: (message: (name: string, receive: (data: string) => void) => void) => void,
) {
  const controller = new AbortController();
  const options = { signal: controller.signal };
  let confirmed = false;
  function reset() {
    confirmed = false;
  }
  function expired() {
    controller.abort();
    handlers.expired();
  }
  source.addEventListener("open", reset, options);
  source.addEventListener(
    "access",
    (event) => {
      const payload = event instanceof MessageEvent ? parseJsonOrNull(event.data) : null;
      const key = liveAccessKeyOf(payload);
      const companyId = payload && typeof payload === "object" && "companyId" in payload ? payload.companyId : undefined;
      if (!key || key !== handlers.access || (companyId !== null && (typeof companyId !== "string" || !companyId))) {
        receiveAccess(key);
        expired();
        return;
      }
      if (companyId !== handlers.companyId) {
        controller.abort();
        handlers.scopeChanged();
        return;
      }
      confirmed = true;
      handlers.open();
    },
    options,
  );
  function message(name: string, receive: (data: string) => void) {
    source.addEventListener(
      name,
      (event) => {
        if (!confirmed || !(event instanceof MessageEvent)) return;
        handlers.open();
        receive(event.data);
      },
      options,
    );
  }
  listen(message);
  source.addEventListener("expired", expired, options);
  for (const name of ["restart", "error"] as const) {
    source.addEventListener(name, reset, options);
    source.addEventListener(name, handlers[name], options);
  }
  return () => controller.abort();
}

export function listenToLiveSource(source: EventTarget, handlers: LiveHandlers & { status: (value: LiveStatus) => void }) {
  return listenToScopedSource(source, handlers, (message) => {
    for (const topic of LIVE_TOPICS) message(topic, (data) => receiveLiveEvent(topic, parseJsonOrNull(data)));
    message("status", (data) => {
      const payload = liveStatusOf(parseJsonOrNull(data));
      if (payload) handlers.status(payload);
    });
    message("ping", (data) => receiveLiveHeartbeat(Number(data)));
  });
}
