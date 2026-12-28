import { Chip } from "@heroui/react";
import { Cable, Link2 } from "lucide-react";
import { useTranslations } from "next-intl";
import type { AccountRow } from "./account-rows";
import { ACCOUNT_STATE_COLOR } from "./account-status";
import { CeilingChip } from "./ceiling-mark";
import ConnectPrivacyChips from "./connect-privacy-chips";

export function useAccountPresentation() {
  const t = useTranslations("Subscriptions");
  return (account: AccountRow) => {
    const { connect } = account;
    const connectHint = !connect
      ? null
      : connect.held && connect.status === "active"
        ? t("connectLoggingHint", { reason: connect.holdReason, logging: connect.logging, pii: connect.pii })
        : t("connectHint", { status: connect.status });
    const status = (
      <>
        <Chip size="sm" variant="soft" color={ACCOUNT_STATE_COLOR[account.state]} className="whitespace-nowrap">
          {t("status", { status: account.state })}
        </Chip>
        {account.partial ? (
          <Chip size="sm" variant="soft" color="warning" className="whitespace-nowrap">
            {t("limits.partial", { reached: account.partial.reached, total: account.partial.total })}
          </Chip>
        ) : null}
      </>
    );
    const badges = (
      <>
        {account.sharedVia !== null ? (
          <Chip size="sm" variant="soft" color="accent" className="whitespace-nowrap">
            <Link2 size={12} aria-hidden />
            {t("sharedVia", { named: String(account.sharedVia !== ""), label: account.sharedVia })}
          </Chip>
        ) : null}
        <CeilingChip ceiling={account.ceiling} />
        {account.manageOff ? (
          <Chip size="sm" variant="soft" className="whitespace-nowrap">
            {t("manageOff")}
          </Chip>
        ) : null}
        {connect ? (
          <>
            <Chip size="sm" variant="soft" color="accent" className="whitespace-nowrap">
              <Cable size={12} aria-hidden />
              {t("connectVia", { label: connect.label })}
            </Chip>
            <ConnectPrivacyChips logging={connect.logging} pii={connect.pii} />
          </>
        ) : null}
      </>
    );
    return { status, badges, connectHint, subtitle: account.subtitle ?? t("noAccount") };
  };
}
