import { companyOf } from "@/lib/auth/scope";
import { requireConsolePage } from "../_components/page-access";
import { loadOverviewAction } from "./_action";
import OverviewDashboard from "./_components/overview-dashboard";

export default async function OverviewPage() {
  const session = await requireConsolePage("/overview");
  const initialCompanyId = companyOf(session);
  const initialResult = await loadOverviewAction(initialCompanyId);

  return <OverviewDashboard initialCompanyId={initialCompanyId} initialResult={initialResult} />;
}
