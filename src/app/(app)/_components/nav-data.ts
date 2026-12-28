import {
  Activity,
  BarChart3,
  Blocks,
  Building2,
  Code2,
  KeyRound,
  LayoutDashboard,
  Library,
  MessagesSquare,
  Network,
  Plug,
  Settings,
  Shield,
  User,
} from "lucide-react";
import { canOpenSection, sectionAccess, sectionVisible } from "@/lib/console/nav-access";
import type { Permission } from "@/types/auth";
import type { NavItem, NavSection, ScopeKind } from "@/types/console";

export const NAV: NavSection[] = [
  {
    id: "home",
    labelKey: "sections.home",
    untitled: true,
    items: [
      { ...sectionAccess("/overview", "platform"), labelKey: "items.overview", icon: LayoutDashboard },
      { ...sectionAccess("/overview", "company"), labelKey: "items.overview", icon: LayoutDashboard },
      { ...sectionAccess("/chat", "both"), labelKey: "items.chat", icon: MessagesSquare },
    ],
  },
  {
    id: "organization",
    labelKey: "sections.organization",
    items: [
      { ...sectionAccess("/companies", "platform"), labelKey: "items.companies", icon: Building2 },
      { ...sectionAccess("/companies", "company"), labelKey: "items.company", icon: Building2 },
      { ...sectionAccess("/keys", "both"), labelKey: "items.keys", icon: KeyRound },
      { ...sectionAccess("/users", "platform"), labelKey: "items.users", icon: User },
    ],
  },
  {
    id: "gateway",
    labelKey: "sections.gateway",
    items: [
      { ...sectionAccess("/providers", "platform"), labelKey: "items.providers", icon: Plug },
      { ...sectionAccess("/models", "platform"), labelKey: "items.models", icon: Network },
    ],
  },
  {
    id: "policies",
    labelKey: "sections.policies",
    items: [
      { ...sectionAccess("/guardrails", "both"), labelKey: "items.guardrails", icon: Shield },
      { ...sectionAccess("/knowledge", "both"), labelKey: "items.knowledge", icon: Library },
      { ...sectionAccess("/mcp", "both"), labelKey: "items.mcp", icon: Blocks },
    ],
  },
  {
    id: "insights",
    labelKey: "sections.insights",
    items: [
      { ...sectionAccess("/usage", "both"), labelKey: "items.usage", icon: BarChart3 },
      { ...sectionAccess("/logs", "both"), labelKey: "items.logs", icon: Activity },
    ],
  },
  {
    id: "system",
    labelKey: "sections.system",
    pinned: true,
    items: [
      { ...sectionAccess("/settings", "platform"), labelKey: "items.settings", icon: Settings },
      { ...sectionAccess("/developer", "both"), labelKey: "items.developer", icon: Code2 },
    ],
  },
];

const NAV_ITEMS = NAV.flatMap((section) => section.items);
const NO_NAV_HOME = "/account";

function inScope(item: Pick<NavItem, "scope">, scope: ScopeKind): boolean {
  return item.scope === "both" || item.scope === scope;
}

function matchesPath(item: Pick<NavItem, "href">, pathname: string): boolean {
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function canSee(permissions: readonly Permission[], item: Pick<NavItem, "permission" | "scope">, scope: ScopeKind = "platform") {
  return sectionVisible(permissions, item, scope);
}

export function visibleNav(permissions: readonly Permission[], scope: ScopeKind): NavSection[] {
  return NAV.map((section) => ({
    ...section,
    items: section.items.filter((item) => canSee(permissions, item, scope)),
  })).filter((section) => section.items.length > 0);
}

export function canOpen(permissions: readonly Permission[], pathname: string, scope: ScopeKind): boolean {
  return canOpenSection(permissions, pathname, scope);
}

export function homePath(permissions: readonly Permission[], scope: ScopeKind = "platform"): string {
  const first = NAV_ITEMS.find((item) => canSee(permissions, item, scope));
  return first?.href ?? NO_NAV_HOME;
}

export function navItemFor(pathname: string, scope: ScopeKind): NavItem | undefined {
  return NAV_ITEMS.find((item) => inScope(item, scope) && matchesPath(item, pathname));
}

export function isConsolePath(href: string): boolean {
  const pathname = href.split(/[?#]/, 1)[0] ?? "";
  return NAV_ITEMS.some((item) => matchesPath(item, pathname));
}

export function platformOnlyPath(pathname: string): boolean {
  const matching = NAV_ITEMS.filter((item) => matchesPath(item, pathname));
  return matching.length > 0 && matching.every((item) => item.scope === "platform");
}
