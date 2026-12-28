"use server";

import { runAction } from "@/lib/http/action-result";
import { loadOverview } from "@/lib/console/overview";

export async function loadOverviewAction(expectedCompanyId: string | null) {
  return runAction(() => loadOverview(expectedCompanyId));
}
