import { Breadcrumbs, Button, Separator, Tooltip } from "@heroui/react";
import { Building2, Menu, PanelLeftClose, PanelLeftOpen, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { usePathname } from "@/i18n/routing";
import BrandMark from "@/components/brand/brand-mark";
import { useConsoleScope } from "./console-scope";
import LiveBadge from "./live-badge";
import { canSee, homePath, navItemFor } from "./nav-data";
import { useConsoleUser } from "./console-user";
import UserMenu from "./user-menu";

type ConsoleTopbarProps = {
  collapsed: boolean;
  onOpenMenu: () => void;
  onToggleCollapsed: () => void;
};

export default function ConsoleTopbar({ collapsed, onOpenMenu, onToggleCollapsed }: ConsoleTopbarProps) {
  const { permissions } = useConsoleUser();
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { scope, kind, shown } = useConsoleScope();
  const selected = navItemFor(pathname, kind);
  const item = selected && canSee(permissions, selected, kind) ? selected : undefined;
  const account = pathname === "/account" || pathname.startsWith("/account/");
  const label = item?.labelKey ?? (account ? "account" : null);
  const title = label ? t(label) : "";
  const parentHref = item && pathname !== item.href ? item.href : undefined;
  const alias = scope.kind === "company" ? scope.alias : "";
  const scopeLabel = t("scope.label", { kind, alias });
  const ScopeIcon = kind === "company" ? Building2 : ShieldCheck;
  const toggleLabel = t("toggleCollapsed", { collapsed: String(collapsed) });
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-1.5 bg-background px-3 sm:gap-2 sm:px-4 md:px-5">
        <Button isIconOnly size="sm" variant="ghost" aria-label={t("openMenu")} onPress={onOpenMenu} className="md:hidden">
          <Menu size={16} aria-hidden />
        </Button>
        <div className="hidden items-center gap-3 md:flex">
          <Tooltip delay={300} closeDelay={0}>
            <Button isIconOnly size="sm" variant="ghost" aria-label={toggleLabel} aria-expanded={!collapsed} onPress={onToggleCollapsed}>
              <ToggleIcon size={16} aria-hidden />
            </Button>
            <Tooltip.Content placement="bottom start">{toggleLabel}</Tooltip.Content>
          </Tooltip>
          <Separator orientation="vertical" className="h-4" />
        </div>
        <div className="flex min-w-0 flex-1 items-center gap-2 md:hidden">
          <BrandMark />
          <span className="truncate text-sm font-semibold tracking-tight text-foreground">{title || t("appName")}</span>
        </div>
        <Breadcrumbs aria-label={t("location")} className="hidden min-w-0 flex-1 md:flex">
          <Breadcrumbs.Item href={homePath(permissions, kind)}>{scopeLabel}</Breadcrumbs.Item>
          {title ? <Breadcrumbs.Item href={parentHref}>{title}</Breadcrumbs.Item> : null}
          {parentHref ? <Breadcrumbs.Item>{t("details")}</Breadcrumbs.Item> : null}
        </Breadcrumbs>
        {shown ? (
          <Button
            size="sm"
            variant="tertiary"
            aria-label={t("scope.openDrawer", { current: scopeLabel })}
            onPress={onOpenMenu}
            className="max-w-28 md:hidden"
          >
            <ScopeIcon size={14} aria-hidden className="shrink-0" />
            <span className="truncate">{alias || t("scope.platform")}</span>
          </Button>
        ) : null}
        <LiveBadge />
        <div className="flex md:hidden">
          <UserMenu variant="compact" />
        </div>
      </header>
      <Separator />
    </>
  );
}
