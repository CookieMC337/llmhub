import RouteMessages from "@/i18n/route-messages";
import { hasPerm, PERMISSIONS } from "@/lib/auth/permissions";
import { requireConsolePage } from "../../_components/page-access";

export default async function KnowledgeDetailLayout({ children }: { children: React.ReactNode }) {
  const { permissions } = await requireConsolePage("/knowledge");
  const manage = hasPerm(permissions, PERMISSIONS.KNOWLEDGE_MANAGE);
  return (
    <RouteMessages
      selection={{
        Markdown: true,
        Guardrails: ["entityLabel"],
        Logs: ["detail.placeholder"],
        Mcp: ["agentAccess"],
        ...(manage ? { KnowledgeCrawl: true, KnowledgeSync: true } : {}),
      }}
    >
      {children}
    </RouteMessages>
  );
}
