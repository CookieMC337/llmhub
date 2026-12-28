"use client";

import { useTranslations } from "next-intl";
import PageStatus, { LoadError } from "@/components/console/page-status";
import { useActionData } from "@/lib/hooks/use-action-data";
import type { ConnectPage } from "@/types/connect";
import { loadConnectPageAction } from "../_action";
import ConnectLinks from "./connect-links";
import ConnectShares from "./connect-shares";
import ConnectStatsSection from "./connect-stats";

export default function ConnectTab({ onAccountsChanged }: { onAccountsChanged: () => void }) {
  const t = useTranslations("HubConnect");
  const page = useActionData<ConnectPage>(loadConnectPageAction);
  const { data, setData } = page;
  if (!data) return <PageStatus state={page} layout="table" />;

  const { links, shares, canManage, usageDays, shareable, gatewayLogs, platformPii } = data;
  return (
    <div className="space-y-8">
      <LoadError state={page} />
      <p className="max-w-3xl text-sm text-muted">{t("intro")}</p>
      <ConnectLinks
        links={links}
        canManage={canManage}
        usageDays={usageDays}
        onChange={(update) => {
          setData((current) => ({ ...current, links: update(current.links) }));
          onAccountsChanged();
        }}
      />
      <ConnectShares
        shares={shares}
        shareable={shareable}
        gatewayLogs={gatewayLogs}
        platformPii={platformPii}
        canManage={canManage}
        usageDays={usageDays}
        onChange={(update) => setData((current) => ({ ...current, shares: update(current.shares) }))}
      />
      <ConnectStatsSection shares={shares} links={links} />
    </div>
  );
}
