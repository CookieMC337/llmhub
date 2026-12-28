import RouteMessages from "@/i18n/route-messages";
import { requireSectionMessages } from "../_components/page-access";

export default async function OverviewLayout({ children }: { children: React.ReactNode }) {
  return <RouteMessages selection={await requireSectionMessages("/overview")}>{children}</RouteMessages>;
}
