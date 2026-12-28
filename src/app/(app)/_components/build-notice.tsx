import { Button } from "@heroui/react";
import { ArrowUpCircle, ExternalLink, RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { reloadRequired } from "@/lib/updates/build-change";
import { reloadPage, useBuildStatus } from "./build-status";
import InstallUpdate from "./install-update";

export default function BuildNotice({ collapsed }: { collapsed: boolean }) {
  const t = useTranslations("Common");
  const status = useBuildStatus();
  if (!status) return null;

  if (reloadRequired(status.loaded, status.served?.version ?? null)) {
    return collapsed ? (
      <div className="flex justify-center">
        <Button isIconOnly size="sm" variant="secondary" aria-label={t("version.reloadLabel")} onPress={reloadPage}>
          <RotateCw size={14} aria-hidden />
        </Button>
      </div>
    ) : (
      <div className="flex items-center gap-2.5 px-2 py-1">
        <IconTile icon={RotateCw} tone="success" size="sm" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{t("version.ready")}</span>
        <Button size="sm" variant="secondary" aria-label={t("version.reloadLabel")} onPress={reloadPage}>
          {t("version.reload")}
        </Button>
      </div>
    );
  }

  const updater = status.live?.updater;
  if (updater?.connected && !updater.pinned && (updater.available || status.health === "updating")) {
    return (
      <InstallUpdate
        updater={updater}
        canManage={status.live?.canManage ?? false}
        installing={status.health === "updating"}
        latest={status.update?.available ? status.update.latest : null}
        collapsed={collapsed}
        onView={status.setUpdater}
      />
    );
  }

  const update = status.update;
  if (!update?.available || !update.url) return null;
  const label = t("version.updateLabel", { version: update.latest ?? "" });
  return (
    <a
      href={update.url}
      target="_blank"
      rel="noreferrer noopener"
      aria-label={label}
      title={label}
      className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-default ${collapsed ? "justify-center" : ""}`}
    >
      <IconTile icon={ArrowUpCircle} tone="accent" size="sm" />
      {!collapsed ? (
        <>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-foreground">{t("version.updateAvailable")}</span>
            <span className="block truncate text-xs text-muted">{update.latest}</span>
          </span>
          <ExternalLink size={14} aria-hidden className="shrink-0 text-muted" />
        </>
      ) : null}
    </a>
  );
}
