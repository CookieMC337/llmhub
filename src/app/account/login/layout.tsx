import { PUBLIC_MESSAGES } from "@/i18n/public-messages";
import RouteMessages from "@/i18n/route-messages";

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return <RouteMessages selection={PUBLIC_MESSAGES.login}>{children}</RouteMessages>;
}
