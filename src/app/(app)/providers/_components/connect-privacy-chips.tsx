import { Chip } from "@heroui/react";
import { CircleHelp, Eye, EyeOff, ScanSearch, ShieldCheck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ConnectHostLogging } from "@/types/connect";
import { LOGGING_COLOR } from "./connect-view";

const LOGGING_ICON = { on: Eye, off: EyeOff, unknown: CircleHelp } satisfies Record<ConnectHostLogging, LucideIcon>;
const PII_ICON = { on: ScanSearch, off: ShieldCheck, unknown: CircleHelp } satisfies Record<ConnectHostLogging, LucideIcon>;

export default function ConnectPrivacyChips({ logging, pii }: { logging: ConnectHostLogging; pii: ConnectHostLogging }) {
  const t = useTranslations("HubConnect");
  const LoggingIcon = LOGGING_ICON[logging];
  const PiiIcon = PII_ICON[pii];
  return (
    <>
      <Chip size="sm" variant="soft" color={LOGGING_COLOR[logging]} className="whitespace-nowrap">
        <LoggingIcon size={12} aria-hidden />
        {t("logging", { logging })}
      </Chip>
      <Chip size="sm" variant="soft" color={LOGGING_COLOR[pii]} className="whitespace-nowrap">
        <PiiIcon size={12} aria-hidden />
        {t("pii", { pii })}
      </Chip>
    </>
  );
}
