import "server-only";
import { redirect } from "next/navigation";
import { requireAuth } from "@/lib/auth/guards";
import { choosesWorkspace, companyOf } from "@/lib/auth/scope";
import type { AuthenticatedSession } from "@/types/auth";
import { sectionMessages, type ConsoleSection } from "./console-messages";
import { canOpen } from "./nav-data";

export async function requireConsolePage(pathname: string): Promise<AuthenticatedSession> {
  const session = await requireAuth();
  if (!canOpen(session.permissions, pathname, companyOf(session) ? "company" : "platform")) redirect("/");
  return session;
}

export async function requireSectionMessages(section: ConsoleSection) {
  const session = section === "/account" ? await requireAuth() : await requireConsolePage(section);
  return sectionMessages(section, session.permissions, choosesWorkspace(session) || !companyOf(session));
}
