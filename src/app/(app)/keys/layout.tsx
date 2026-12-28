import RouteMessages from "@/i18n/route-messages";
import { requireSectionMessages } from "../_components/page-access";

export default async function KeysLayout({ children }: { children: React.ReactNode }) {
  return <RouteMessages selection={await requireSectionMessages("/keys")}>{children}</RouteMessages>;
}
