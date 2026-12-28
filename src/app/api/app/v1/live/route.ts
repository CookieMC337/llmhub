import { appRoute } from "@/lib/app-api/http";
import { sessionAccessKey } from "@/lib/auth/console-scope";
import { spendScope } from "@/lib/auth/scope";
import { problemResponse } from "@/lib/http/problem";
import { liveClosing } from "@/lib/updates/live";
import { parseLiveTopics } from "@/lib/updates/live-events";
import { LIVE_HEADERS, liveAccess, liveStream } from "@/lib/updates/live-stream";
import { liveTopicsQuerySchema } from "@/schemas/app/search";

export const dynamic = "force-dynamic";

export const GET = appRoute({ permission: null, query: liveTopicsQuerySchema }, async ({ req, principal, query }) => {
  if (liveClosing()) {
    const closing = problemResponse(req, "SERVICE_UNAVAILABLE");
    closing.headers.set("Connection", "close");
    closing.headers.set("Retry-After", "5");
    return closing;
  }
  const stream = liveStream({
    kind: "app",
    sessionId: principal.sessionId,
    access: liveAccess(principal.permissions, spendScope(principal), sessionAccessKey(principal)),
    topics: parseLiveTopics(query.topics ?? null),
    signal: req.signal,
  });
  return new Response(stream, { headers: LIVE_HEADERS });
});
