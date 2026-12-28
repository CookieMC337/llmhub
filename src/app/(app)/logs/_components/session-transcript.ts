import type { LogChatRequest, LogChatThread, LogChatTurn, TranscriptEntry } from "@/types/logs";

const CLIENT_CLOSED = 499;

export type ThreadChildren = ReadonlyMap<LogChatTurn, readonly LogChatThread[]>;

export type TranscriptItem =
  | { type: "restart"; key: string }
  | { type: "resent"; key: string; request: LogChatRequest }
  | { type: "entry"; key: string; entry: TranscriptEntry; avatar: boolean }
  | { type: "error"; key: string; request: LogChatRequest }
  | { type: "footer"; key: string; request: LogChatRequest }
  | { type: "thread"; key: string; thread: LogChatThread };

export function fromUser(entry: TranscriptEntry): boolean {
  return entry.role === "user" && entry.kind !== "tool_result";
}

export function indexThreads(threads: readonly LogChatThread[], mainId: string | null) {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const main = (mainId && byId.get(mainId)) || threads[0];
  const children = new Map<LogChatTurn, LogChatThread[]>();
  const attached = new Set<string>();
  const requests = new Map<string, { threadId: string; turn: LogChatTurn }>();

  function attach(id: string, threadId: string, turn: LogChatTurn) {
    if (!id || id === main?.id || id === threadId || attached.has(id)) return;
    const child = byId.get(id);
    if (!child || (child.kind === "helper" && !child.parent)) return;
    attached.add(id);
    const siblings = children.get(turn) ?? [];
    siblings.push(child);
    children.set(turn, siblings);
  }

  for (const thread of threads) {
    for (const turn of thread.turns) {
      requests.set(turn.request.id, { threadId: thread.id, turn });
      for (const id of turn.children) attach(id, thread.id, turn);
    }
  }
  for (const { id, parent } of threads) {
    if (!parent || attached.has(id)) continue;
    const host = requests.get(parent.requestId);
    if (host?.threadId === parent.threadId) attach(id, host.threadId, host.turn);
  }
  const others = threads.filter((thread) => thread.id !== main?.id && !attached.has(thread.id));
  return { main, others, children };
}

export function transcriptItems(thread: LogChatThread, children: ThreadChildren): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  let agentSpeaking = false;
  for (const turn of thread.turns) {
    const { request } = turn;
    if (turn.restart) items.push({ type: "restart", key: `${request.id}:restart` });
    if (request.resent > 0) items.push({ type: "resent", key: `${request.id}:resent`, request });
    const entries = [...turn.input, ...turn.output];
    const turnChildren = children.get(turn) ?? [];
    const byCall = turnChildren.length ? new Map<string, LogChatThread[]>() : null;
    if (byCall) {
      for (const child of turnChildren) {
        const callId = child.parent?.callId;
        if (!callId) continue;
        const list = byCall.get(callId) ?? [];
        list.push(child);
        byCall.set(callId, list);
      }
    }
    entries.forEach((entry, index) => {
      const agent = !fromUser(entry);
      items.push({ type: "entry", key: `${request.id}:${index}`, entry, avatar: agent && !agentSpeaking });
      agentSpeaking = agent;
      if (byCall && entry.kind === "tool_call" && entry.callId) {
        const attached = byCall.get(entry.callId);
        if (attached) {
          byCall.delete(entry.callId);
          for (const child of attached) {
            items.push({ type: "thread", key: `${request.id}:thread:${child.id}`, thread: child });
          }
        }
      }
    });
    if (request.status >= 400 && request.status !== CLIENT_CLOSED) items.push({ type: "error", key: `${request.id}:error`, request });
    items.push({ type: "footer", key: `${request.id}:footer`, request });
    for (const child of turnChildren) {
      if (child.parent?.callId && !byCall?.has(child.parent.callId)) continue;
      items.push({ type: "thread", key: `${request.id}:thread:${child.id}`, thread: child });
    }
  }
  return items;
}
