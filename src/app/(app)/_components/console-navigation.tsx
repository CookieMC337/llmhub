import { useId } from "react";
import { Separator, Tooltip } from "@heroui/react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/routing";
import type { NavItem, NavSection } from "@/types/console";
import { useConsoleScope } from "./console-scope";
import { useConsoleUser } from "./console-user";
import { navItemFor, visibleNav } from "./nav-data";
import { useNavAlert } from "./vector-status";

const ITEM_TONE = {
  active: "bg-foreground/8 font-medium text-foreground",
  idle: "text-muted hover:bg-foreground/5 hover:text-foreground",
} as const;

type NavigationProps = {
  collapsed: boolean;
  onNavigate?: () => void;
};

function NavLink({ item, active, collapsed, onNavigate }: NavigationProps & { item: NavItem; active: boolean }) {
  const t = useTranslations("Sidebar");
  const Icon = item.icon;
  const label = t(item.labelKey);
  const alert = useNavAlert(item.href);
  const tone = active ? ITEM_TONE.active : ITEM_TONE.idle;
  const icon = <Icon size={16} aria-hidden className={active ? "shrink-0 text-accent" : "shrink-0"} />;

  if (collapsed) {
    return (
      <Tooltip delay={0} closeDelay={0}>
        <Tooltip.Trigger<"a">
          className={`relative flex size-9 items-center justify-center rounded-xl motion-safe:transition-colors ${tone}`}
          render={(props) => (
            <Link
              {...props}
              role={undefined}
              href={item.href}
              aria-current={active ? "page" : undefined}
              aria-label={alert ? `${label}, ${alert}` : label}
            >
              {icon}
              {alert ? <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-danger" /> : null}
            </Link>
          )}
        />
        <Tooltip.Content placement="right">{label}</Tooltip.Content>
      </Tooltip>
    );
  }

  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={`flex h-8 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm motion-safe:transition-colors ${tone}`}
    >
      {icon}
      <span className="truncate">{label}</span>
      {alert ? (
        <>
          <span className="sr-only">{alert}</span>
          <span aria-hidden className="ml-auto size-2 shrink-0 rounded-full bg-danger" />
        </>
      ) : null}
    </Link>
  );
}

type NavListProps = NavigationProps & { activeHref?: string };

function NavItems({ items, labelledBy, activeHref, ...navigation }: NavListProps & { items: NavItem[]; labelledBy?: string }) {
  return (
    <ul aria-labelledby={labelledBy} className={navigation.collapsed ? "flex flex-col items-center gap-1" : "flex flex-col gap-px"}>
      {items.map((item) => (
        <li key={item.href}>
          <NavLink item={item} active={item.href === activeHref} {...navigation} />
        </li>
      ))}
    </ul>
  );
}

function NavSections({ sections, ...navigation }: NavListProps & { sections: NavSection[] }) {
  const t = useTranslations("Sidebar");
  const idPrefix = useId();
  const { collapsed } = navigation;

  return (
    <div className={collapsed ? "flex flex-col gap-2" : "flex flex-col gap-4"}>
      {sections.map((section, index) => {
        const labelId = collapsed || section.untitled ? undefined : `${idPrefix}-${section.id}`;
        return (
          <div key={section.id} className={collapsed ? "flex flex-col gap-2" : undefined}>
            {collapsed && index > 0 ? <Separator /> : null}
            {labelId ? (
              <p id={labelId} className="px-2.5 pb-1 text-xs font-medium text-muted">
                {t(section.labelKey)}
              </p>
            ) : null}
            <NavItems items={section.items} labelledBy={labelId} {...navigation} />
          </div>
        );
      })}
    </div>
  );
}

export default function ConsoleNavigation({ collapsed, onNavigate }: NavigationProps) {
  const t = useTranslations("Sidebar");
  const { kind } = useConsoleScope();
  const { permissions } = useConsoleUser();
  const pathname = usePathname();
  const navigation = { collapsed, onNavigate, activeHref: navItemFor(pathname, kind)?.href };
  const sections = visibleNav(permissions, kind);
  const primary = sections.filter((section) => !section.pinned);
  const pinned = sections.filter((section) => section.pinned).flatMap((section) => section.items);

  return (
    <nav aria-label={t("primaryNav")} className="flex min-h-0 flex-1 flex-col">
      <div className={`min-h-0 flex-1 overflow-y-auto py-2 ${collapsed ? "px-2" : "px-3"}`}>
        <NavSections sections={primary} {...navigation} />
      </div>
      {pinned.length ? (
        <div className={collapsed ? "p-2" : "px-3 py-2"}>
          <NavItems items={pinned} {...navigation} />
        </div>
      ) : null}
    </nav>
  );
}
