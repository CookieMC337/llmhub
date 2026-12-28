import { mcpOnlyKind } from "@/lib/keys/kind";
import { ceilingOf, cleanGrant, explainAccess } from "@/lib/mcp/resolve";
import type {
  McpAccessGrant,
  McpAssignmentView,
  McpCeiling,
  McpExplanation,
  McpKeyAccess,
  McpKeyAccessChoice,
  McpKeyServerAccess,
} from "@/types/mcp";

export type KeyMcpSave = { keyId: string; servers: McpKeyAccessChoice[]; serverIds?: string[] };

export type KeyMcpDraft = {
  access: McpKeyAccess;
  choices: Partial<Record<string, McpKeyAccessChoice>>;
  limited: boolean;
  serverIds: string[];
};

export function keyMcpDraft(access: McpKeyAccess): KeyMcpDraft {
  return { access, choices: {}, limited: access.serverIds.length > 0, serverIds: access.serverIds };
}

function sameIds(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const ids = new Set(b);
  return a.every((id) => ids.has(id));
}

function sameGrant(a: McpAccessGrant | null, b: McpAccessGrant | null) {
  if (!a || !b) return a === b;
  return a.access === b.access && sameIds(a.extraTools, b.extraTools) && sameIds(a.blockedTools, b.blockedTools);
}

function statusOf(server: McpKeyServerAccess, explanation: McpExplanation, included: boolean) {
  if (!server.enabled) return "paused";
  if (!included) return "excluded";
  if (explanation.state !== "granted") return explanation.state;
  if (!server.connected) return "unconnected";
  return "available";
}

function inheritedCeiling(base: McpExplanation): McpCeiling {
  const names = new Set(base.tools);
  return {
    level: base.state === "granted" ? base.level : null,
    limitedBy: base.limitedBy,
    allows: (tool) => names.has(tool.name),
  };
}

function serverRow(draft: KeyMcpDraft, server: McpKeyServerAccess, included: boolean) {
  const { access, choices } = draft;
  const { serverId, rule, inherited } = server;
  const edited = Object.hasOwn(choices, serverId) ? choices[serverId] : undefined;
  const choice: McpKeyAccessChoice = edited ?? {
    serverId,
    access: rule?.access ?? "inherit",
    extraTools: rule?.extraTools ?? [],
    blockedTools: rule?.blockedTools ?? [],
  };
  const grant = cleanGrant(choice);
  const own: McpAssignmentView | null = grant ? { scope: "key", id: access.keyId, label: access.label, ...grant } : null;
  const explanation = explainAccess(server, own ? [...inherited, own] : inherited, access.chain);
  const ceiling =
    choice.access === "inherit"
      ? inheritedCeiling(own ? explainAccess(server, inherited, access.chain) : explanation)
      : ceilingOf(server, inherited, Boolean(access.chain.keyNarrowsOnly));
  return {
    server,
    choice,
    included,
    changed: Boolean(edited) && !sameGrant(grant, rule && cleanGrant(rule)),
    status: statusOf(server, explanation, included),
    toolCount: explanation.tools.length,
    ceiling,
  };
}

export type KeyMcpRow = ReturnType<typeof serverRow>;

export function keyMcpView(draft: KeyMcpDraft) {
  const { access } = draft;
  const token = mcpOnlyKind(access.keyKind);
  const limited = token || draft.limited;
  const serverIds = limited ? draft.serverIds : [];
  const selected = new Set(serverIds);
  const rows = access.servers.map((server) => serverRow(draft, server, !limited || selected.has(server.serverId)));
  const available = rows.filter((row) => row.status === "available");
  const servers = rows.filter((row) => row.changed).map((row) => row.choice);
  const listChanged = !sameIds(serverIds, access.serverIds);
  const listInvalid = limited && !rows.some((row) => row.included);
  const changeCount = servers.length + (listChanged ? 1 : 0);
  const input: KeyMcpSave | null = changeCount && !listInvalid ? { keyId: access.keyId, servers, ...(listChanged ? { serverIds } : {}) } : null;

  return {
    rows,
    token,
    limited,
    listInvalid,
    changeCount,
    input,
    serverCount: available.length,
    toolCount: available.reduce((total, row) => total + row.toolCount, 0),
  };
}
