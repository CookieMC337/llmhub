import { appRoute } from "@/lib/app-api/http";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { spendScope } from "@/lib/auth/scope";
import { liveSince } from "@/lib/gateway/request-logs/log-live";
import { logStream } from "@/lib/gateway/request-logs/log-stream";
import { logFiltersFromSearch } from "@/lib/gateway/request-logs/request-log-query";
import { problemResponse } from "@/lib/http/problem";
import { liveClosing } from "@/lib/updates/live";
import { appLiveSessionAccess, LIVE_HEADERS } from "@/lib/updates/live-stream";
import { liveLogsQuerySchema } from "@/schemas/app/logs";

export const dynamic = "force-dynamic";

export const GET = appRoute({ permission: PERMISSIONS.SPEND_READ, query: liveLogsQuerySchema }, async ({ req, principal }) => {
  if (liveClosing()) {
    const closing = problemResponse(req, "SERVICE_UNAVAILABLE");
    closing.headers.set("Connection", "close");
    closing.headers.set("Retry-After", "5");
    return closing;
  }
  const url = new URL(req.url);
  const scope = spendScope(principal);
  const stream = logStream({
    sessionId: principal.sessionId,
    scope,
    filters: logFiltersFromSearch(url.search),
    sinceMs: liveSince(url.searchParams.get("since"), Date.now()),
    signal: req.signal,
    checkAccess: appLiveSessionAccess(scope.orgId ?? null),
  });
  return new Response(stream, { headers: LIVE_HEADERS });
});
