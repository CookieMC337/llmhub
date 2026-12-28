import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PUBLIC_MESSAGES } from "@/i18n/public-messages";
import RouteMessages from "@/i18n/route-messages";
import { operatorCount } from "@/lib/bootstrap/operators";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function SetupLayout({ children }: { children: React.ReactNode }) {
  if ((await operatorCount()) > 0) redirect("/");
  return <RouteMessages selection={PUBLIC_MESSAGES.setup}>{children}</RouteMessages>;
}
