import { appRoute } from "@/lib/app-api/http";
import { loadOverview } from "@/lib/console/overview";

export const dynamic = "force-dynamic";

export const GET = appRoute({ permission: null }, () => loadOverview());
