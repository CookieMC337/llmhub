import { redirect } from "next/navigation";
import RouteMessages from "@/i18n/route-messages";
import { mayEmbed } from "@/lib/embed/widgets";
import { requireConsolePage } from "../../_components/page-access";

export default async function WidgetsLayout({ children }: { children: React.ReactNode }) {
  const session = await requireConsolePage("/overview");
  if (!mayEmbed(session)) redirect("/overview");
  return <RouteMessages selection={{ Embed: true, Error: ["code.shared", "code.embed"] }}>{children}</RouteMessages>;
}
