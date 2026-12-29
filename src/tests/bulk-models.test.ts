import { matchesWhere, type TableRow } from "./support/db-match";
import { recordedDb, type DbCall } from "./support/recorded-db";
import assert from "node:assert/strict";
import { beforeEach, test } from "bun:test";
import { runAsPrincipal } from "@/lib/auth/delegation";
import { PERMISSIONS } from "@/lib/auth/permissions";
import { deleteModelGroups, setModelGroupsEnabled } from "@/lib/models/bulk-groups";
import { deleteProvider } from "@/lib/providers/connections";
import { loadProviderRemoval } from "@/lib/providers/removal-preview";
import { MAX_BULK_MODELS } from "@/schemas/models";
import type { AuthenticatedSession, Permission } from "@/types/auth";

function principal(...granted: Permission[]): AuthenticatedSession {
  return {
    error: false,
    sessionId: "s-1",
    user: { id: "u-ops", username: "ops", orgId: null } as AuthenticatedSession["user"],
    isOwner: false,
    role: null,
    permissions: granted,
    secondFactor: "TOTP",
    ipAddress: null,
    userAgent: null,
  };
}

function groupRow(alias: string, enabled = true): TableRow {
  return {
    alias,
    enabled,
    vendor: "",
    displayName: "",
    autoRoutes: null,
    variants: [],
    extraNames: [],
    hiddenExtraNames: [],
    strategy: "least_inflight",
    billingMode: "routed",
    priceInput: "0",
    priceOutput: "0",
    priceTimeZone: "UTC",
    overflowGroup: "",
    numRetries: 0,
    fallbackGroups: [],
    deployments: [],
    priceWindows: [],
  };
}

let groups: TableRow[] = [];
let audits: TableRow[] = [];

function matching(call: DbCall) {
  return groups.filter((row) => matchesWhere(row, call.where));
}

beforeEach(() => {
  groups = [groupRow("alpha"), groupRow("beta", false), groupRow("gamma")];
  audits = [];
  recordedDb.reset({
    ModelGroup: {
      all: matching,
      updateAll: (call) => matching(call).map((row) => Object.assign(row, call.data)),
      deleteAll: (call) => {
        const gone = matching(call);
        groups = groups.filter((row) => !gone.includes(row));
        return gone;
      },
    },
    GatewayAuditLog: {
      createAndCount: (call) => audits.push(...(call.data as TableRow[])),
    },
  });
});

const manager = principal(PERMISSIONS.MODELS_MANAGE);

test("deleting many models takes one transaction and writes one audit entry per model", async () => {
  const result = await runAsPrincipal(manager, () => deleteModelGroups({ aliases: ["Gamma", "alpha", "gamma", "unknown"] }));
  assert.deepEqual(result, { done: ["gamma", "alpha"], failed: [{ alias: "unknown", code: "NOT_FOUND" }] });
  assert.deepEqual(
    groups.map((row) => row.alias),
    ["beta"],
  );
  assert.equal(recordedDb.transactions.length, 1);
  assert.equal(recordedDb.called("ModelGroup", "deleteAll").length, 1);
  assert.equal(recordedDb.called("MediaPrice", "deleteAndCount").length, 1);
  assert.deepEqual(audits.map((row) => [row.action, row.objectId, row.actor]).sort(), [
    ["model.delete", "alpha", "u-ops"],
    ["model.delete", "gamma", "u-ops"],
  ]);
  assert.equal(JSON.parse(String(audits[0]!.beforeJson)).alias, audits[0]!.objectId);
});

test("switching many models audits only those that changed", async () => {
  const result = await runAsPrincipal(manager, () => setModelGroupsEnabled({ aliases: ["alpha", "beta", "unknown"], enabled: true }));
  assert.deepEqual(result, { done: ["alpha", "beta"], failed: [{ alias: "unknown", code: "NOT_FOUND" }] });
  assert.deepEqual(
    audits.map((row) => [row.action, row.objectId, row.beforeJson, row.afterJson]),
    [["model.enable", "beta", '{"enabled":false}', '{"enabled":true}']],
  );
});

test("a failed audit write fails the whole action", async () => {
  recordedDb.handlers.GatewayAuditLog = {
    createAndCount: () => {
      throw new Error("connection lost");
    },
  };
  await assert.rejects(
    runAsPrincipal(manager, () => deleteModelGroups({ aliases: ["alpha"] })),
    /connection lost/,
  );
});

test("empty, oversized, and malformed selections are refused before any read", async () => {
  const many = Array.from({ length: MAX_BULK_MODELS + 1 }, (_, index) => `model-${index}`);
  for (const input of [{ aliases: [] }, { aliases: many }, { aliases: [" "] }, { aliases: "alpha" }, null]) {
    await assert.rejects(
      runAsPrincipal(manager, () => deleteModelGroups(input)),
      /VALIDATION/,
    );
  }
  await assert.rejects(
    runAsPrincipal(manager, () => setModelGroupsEnabled({ aliases: ["alpha"] })),
    /VALIDATION/,
  );
  assert.deepEqual(recordedDb.calls, []);
});

test("deleting models together with their provider also needs the models permission", async () => {
  const operator = principal(PERMISSIONS.PROVIDERS_MANAGE);
  await assert.rejects(
    runAsPrincipal(operator, () => deleteProvider("p1", { models: ["alpha"] })),
    /FORBIDDEN/,
  );
  assert.deepEqual(recordedDb.calls, []);
});

test("the disconnect preview offers model deletion only to those who manage models", async () => {
  recordedDb.handlers.Deployment = {
    all: (call) =>
      [
        { groupAlias: "alpha", providerId: "p1" },
        { groupAlias: "beta", providerId: "p1" },
        { groupAlias: "gamma", providerId: "p1" },
        { groupAlias: "gamma", providerId: null },
      ].filter((row) => matchesWhere(row, call.where)),
  };
  groups = groups.map((row) => ({ ...row, priceWindows: 0 }));
  const operator = await runAsPrincipal(principal(PERMISSIONS.PROVIDERS_MANAGE), () => loadProviderRemoval("p1"));
  assert.deepEqual(operator, { removedGroups: ["alpha"], emptyGroups: ["beta"], canDeleteModels: false, references: null });

  const both = await runAsPrincipal(principal(PERMISSIONS.PROVIDERS_MANAGE, PERMISSIONS.MODELS_MANAGE), () => loadProviderRemoval("p1"));
  assert.equal(both.canDeleteModels, true);
  assert.equal(both.references?.keys, 0);
});
