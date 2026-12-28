"use client";

import { useState } from "react";
import { Drawer, Separator } from "@heroui/react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/routing";
import BrandMark from "@/components/brand/brand-mark";
import { useSidebarCollapsed } from "@/lib/hooks/use-sidebar-collapsed";
import { writeSidebarCookie } from "@/lib/utils/sidebar-cookie";
import BuildNotice from "./build-notice";
import ConsoleNavigation from "./console-navigation";
import ConsoleTopbar from "./console-topbar";
import { useConsoleUser } from "./console-user";
import { useConsoleScope } from "./console-scope";
import { homePath } from "./nav-data";
import ScopeSwitcher from "./scope-switcher";
import UserMenu from "./user-menu";

function BrandLink({ collapsed }: { collapsed: boolean }) {
  const { permissions } = useConsoleUser();
  const t = useTranslations("Sidebar");
  const { kind } = useConsoleScope();
  return (
    <Link
      href={homePath(permissions, kind)}
      aria-label={t("goHome")}
      className={`flex h-14 shrink-0 items-center gap-2.5 ${collapsed ? "justify-center" : "px-5"}`}
    >
      <BrandMark />
      {collapsed ? null : <span className="truncate text-sm font-semibold tracking-tight text-foreground">{t("appName")}</span>}
    </Link>
  );
}

function SidebarMenu({ variant, onNavigate }: { variant: "expanded" | "rail" | "drawer"; onNavigate?: () => void }) {
  const collapsed = variant === "rail";
  return (
    <>
      <ScopeSwitcher variant={variant} />
      <ConsoleNavigation collapsed={collapsed} onNavigate={onNavigate} />
      <Separator />
      <div className={collapsed ? "flex flex-col items-center gap-2 p-2" : "flex flex-col gap-1 p-3"}>
        <div className="empty:hidden">
          <BuildNotice collapsed={collapsed} />
        </div>
        <UserMenu variant={variant} />
      </div>
    </>
  );
}

export default function Sidebar({ initialCollapsed, children }: { initialCollapsed: boolean; children: React.ReactNode }) {
  const t = useTranslations("Sidebar");
  const tCommon = useTranslations("Common");
  const pathname = usePathname();
  const collapsed = useSidebarCollapsed(initialCollapsed);
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawerOpen = drawerPath === pathname;
  const openDrawer = () => setDrawerPath(pathname);
  const closeDrawer = () => setDrawerPath(null);
  const toggleCollapsed = () => writeSidebarCookie(!collapsed);

  return (
    <div className="flex h-svh bg-background text-foreground">
      <aside aria-label={t("sidebar")} className={`hidden shrink-0 flex-col bg-background md:flex ${collapsed ? "w-16" : "w-60"}`}>
        <BrandLink collapsed={collapsed} />
        <SidebarMenu variant={collapsed ? "rail" : "expanded"} />
      </aside>
      <Separator orientation="vertical" className="hidden md:block" />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <ConsoleTopbar collapsed={collapsed} onOpenMenu={openDrawer} onToggleCollapsed={toggleCollapsed} />
        {children}
      </div>
      <Drawer.Backdrop variant="blur" isOpen={drawerOpen} onOpenChange={(open) => setDrawerPath(open ? pathname : null)}>
        <Drawer.Content placement="left">
          <Drawer.Dialog>
            <Drawer.CloseTrigger aria-label={tCommon("close")} />
            <Drawer.Header>
              <Drawer.Heading className="flex items-center gap-2.5">
                <BrandMark />
                {t("appName")}
              </Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="flex flex-col gap-2 p-0">
              <SidebarMenu variant="drawer" onNavigate={closeDrawer} />
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </div>
  );
}
