import { consentMessages } from "@/i18n/public-messages";
import RouteMessages from "@/i18n/route-messages";
import { requireAuth } from "@/lib/auth/guards";
import { canIssueMcpAccess } from "@/lib/mcp/access-tokens";
import { systemPermissionChoices } from "@/lib/mcp/system/access";

export default async function AuthorizeLayout({ children }: { children: React.ReactNode }) {
  const session = await requireAuth();
  const grantable = canIssueMcpAccess(session) ? systemPermissionChoices(session).map((choice) => choice.permission) : null;
  return <RouteMessages selection={consentMessages(grantable)}>{children}</RouteMessages>;
}
