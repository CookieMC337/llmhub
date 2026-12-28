import "server-only";
import db from "@/lib/db/prisma";
import { requireInteractiveSession } from "@/lib/auth/guards";
import { accessKey } from "@/lib/auth/permissions";
import { choosesWorkspace, companyOf } from "@/lib/auth/scope";
import { digest } from "@/lib/crypto";
import type { AuthenticatedSession, Permission, SessionKind } from "@/types/auth";
import type { ConsoleAccess, ConsoleScopeState, ScopeCompany } from "@/types/console";

export async function consoleScopeOf(session: AuthenticatedSession): Promise<ConsoleScopeState> {
  const companyId = companyOf(session);
  const canSwitch = choosesWorkspace(session);
  const companies: ScopeCompany[] = canSwitch
    ? await db.orm.public.Organization.select("id", "alias")
        .orderBy((org) => org.alias.asc())
        .all()
    : [];
  const company = companyId
    ? (companies.find((row) => row.id === companyId) ??
      (await db.orm.public.Organization.where({ id: companyId }).select("id", "alias").first()))
    : null;
  return {
    scope: company ? { kind: "company", id: company.id, alias: company.alias } : { kind: "platform" },
    companies,
    canSwitch,
  };
}

export async function loadConsoleScope(): Promise<ConsoleScopeState> {
  return consoleScopeOf(await requireInteractiveSession());
}

export function viewerAccessKey(
  user: { id: string; orgId: string | null; isOwner: boolean },
  permissions: readonly Permission[],
  kind: SessionKind,
): string {
  const grants = accessKey({ isOwner: user.isOwner, orgId: user.orgId, permissions });
  return kind === "web" ? digest(JSON.stringify([user.id, grants])) : grants;
}

export function sessionAccessKey(session: AuthenticatedSession): string {
  return viewerAccessKey(
    { id: session.user.id, orgId: session.user.orgId, isOwner: session.isOwner },
    session.permissions,
    session.sessionKind ?? "web",
  );
}

export async function loadConsoleAccess(): Promise<ConsoleAccess> {
  return { key: sessionAccessKey(await requireInteractiveSession()) };
}
