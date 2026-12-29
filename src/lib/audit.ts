import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import db, { type Queryable } from "@/lib/db/prisma";
import type { AuditSource } from "@/types/audit";

const auditSource = new AsyncLocalStorage<AuditSource>();

export function runWithAuditSource<T>(source: AuditSource, fn: () => Promise<T>): Promise<T> {
  return auditSource.run(source, fn);
}

export function withAuditSource(after: unknown, source: AuditSource | undefined): unknown {
  if (!source) return after;
  if (after === undefined) return { via: source };
  if (after && typeof after === "object" && !Array.isArray(after)) return { ...after, via: source };
  return { value: after, via: source };
}

type AuditEntry = {
  actor: string;
  action: string;
  objectType: string;
  objectId: string;
  before?: unknown;
  after?: unknown;
};

function auditRow(input: AuditEntry) {
  const after = withAuditSource(input.after, auditSource.getStore());
  return {
    actor: input.actor,
    action: input.action,
    objectType: input.objectType,
    objectId: input.objectId,
    beforeJson: input.before === undefined ? "" : JSON.stringify(input.before),
    afterJson: after === undefined ? "" : JSON.stringify(after),
  };
}

export async function writeAudit(input: AuditEntry): Promise<void> {
  await db.orm.public.GatewayAuditLog.create(auditRow(input));
}

export async function writeAudits(entries: readonly AuditEntry[], q: Queryable = db): Promise<void> {
  if (!entries.length) return;
  await q.orm.public.GatewayAuditLog.createAndCount(entries.map(auditRow));
}
