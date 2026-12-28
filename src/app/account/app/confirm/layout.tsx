import { PUBLIC_MESSAGES } from "@/i18n/public-messages";
import RouteMessages from "@/i18n/route-messages";

export default function AppConfirmLayout({ children }: { children: React.ReactNode }) {
  return <RouteMessages selection={PUBLIC_MESSAGES.confirmation}>{children}</RouteMessages>;
}
