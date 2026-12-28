import assert from "node:assert/strict";
import { test } from "bun:test";
import { keyMcpDraft, keyMcpView } from "@/components/keys/key-mcp-access";
import type { McpKeyAccess, McpKeyServerAccess } from "@/types/mcp";

function server(serverId: string, patch: Partial<McpKeyServerAccess> = {}): McpKeyServerAccess {
  return {
    serverId,
    name: serverId,
    description: "",
    kind: "remote",
    enabled: true,
    connected: true,
    template: false,
    defaultAccess: "read",
    toolsRestricted: false,
    allowedTools: [],
    tools: [
      { name: "list", action: "read", title: "", description: "", inputSchema: {} },
      { name: "edit", action: "write", title: "", description: "", inputSchema: {} },
    ],
    inherited: [],
    rule: null,
    ...patch,
  };
}

function draft(servers: McpKeyServerAccess[], serverIds: string[] = [], keyKind: McpKeyAccess["keyKind"] = "api") {
  return keyMcpDraft({
    keyId: "k",
    label: "Key",
    keyKind,
    company: "org",
    chain: { keyId: "k", orgId: "org", teamId: "", projectId: "", memberId: "", keyNarrowsOnly: keyKind !== "api" },
    serverIds,
    servers,
  });
}

test("key MCP totals include only available servers and tools", () => {
  const view = keyMcpView(
    draft(
      [
        server("paused", { enabled: false }),
        server("excluded"),
        server("blocked", { rule: { scope: "key", id: "k", label: "Key", access: "none", extraTools: [], blockedTools: [] } }),
        server("none", { defaultAccess: "none" }),
        server("unconnected", { connected: false }),
        server("available"),
      ],
      ["blocked", "none", "unconnected", "available"],
    ),
  );
  assert.deepEqual(
    view.rows.map((row) => row.status),
    ["paused", "excluded", "blocked", "none", "unconnected", "available"],
  );
  assert.equal(view.serverCount, 1);
  assert.equal(view.toolCount, 1);
  assert.equal(view.input, null);
});

test("MCP tokens always require a visible server and cannot widen the owner's access", () => {
  const token = draft([server("s")], ["other"], "mcp");
  token.limited = false;
  token.choices.s = { serverId: "s", access: "all", extraTools: [], blockedTools: [] };
  const invalid = keyMcpView(token);
  assert(invalid.limited && invalid.listInvalid);
  assert.equal(invalid.input, null);
  const view = keyMcpView({ ...token, serverIds: ["other", "s"] });
  assert.equal(view.toolCount, 1);
  assert.equal(view.rows[0]!.ceiling.allows({ name: "edit" }), false);
  assert.equal(view.changeCount, 2);
  assert.deepEqual(view.input, { keyId: "k", servers: [token.choices.s], serverIds: ["other", "s"] });
});

test("an inherited block hides a tool but leaves it selectable within the inherited ceiling", () => {
  const key = draft([server("s")]);
  key.choices.s = { serverId: "s", access: "inherit", extraTools: [], blockedTools: ["list"] };
  const view = keyMcpView(key);
  assert.equal(view.toolCount, 0);
  assert(view.rows[0]!.ceiling.allows({ name: "list" }));
  assert(!view.rows[0]!.ceiling.allows({ name: "edit" }));
  assert.deepEqual(view.input, { keyId: "k", servers: [key.choices.s] });
});

test("key MCP saves ignore reordering and send only changed grants or server lists", () => {
  const key = draft(
    [server("a", { rule: { scope: "key", id: "k", label: "Key", access: "all", extraTools: [], blockedTools: ["list", "edit"] } }), server("b")],
    ["a", "b"],
  );
  key.serverIds = ["b", "a"];
  key.choices.a = { serverId: "a", access: "all", extraTools: ["edit"], blockedTools: ["edit", "list"] };
  assert.equal(keyMcpView(key).input, null);
  assert.deepEqual(keyMcpView({ ...key, limited: false }).input, { keyId: "k", servers: [], serverIds: [] });
  key.choices.a = { serverId: "a", access: "inherit", extraTools: [], blockedTools: [] };
  assert.deepEqual(keyMcpView(key).input, { keyId: "k", servers: [key.choices.a] });
});
