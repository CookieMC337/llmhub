import { CONNECT_MAX_CEILING } from "@/lib/connect/protocol";
import type {
  ConnectAccountPool,
  ConnectAccountStatus,
  ConnectHostLogging,
  ConnectLinkStatus,
  ConnectLinkView,
  ConnectShareView,
  ShareableAccount,
} from "@/types/connect";

export type ChipColor = "success" | "warning" | "danger" | "default";

export type LinkState = "active" | "paused" | "held" | "error" | "revoked";

export type ShareState = "active" | "paused" | "waiting";

export const LINK_STATE_COLOR = {
  active: "success",
  paused: "warning",
  held: "warning",
  error: "warning",
  revoked: "danger",
} as const satisfies Record<LinkState, ChipColor>;

export const LOGGING_COLOR = {
  on: "warning",
  off: "success",
  unknown: "default",
} as const satisfies Record<ConnectHostLogging, ChipColor>;

export const SHARE_STATE_COLOR = {
  active: "success",
  paused: "default",
  waiting: "default",
} as const satisfies Record<ShareState, ChipColor>;

export const ACCOUNT_STATUS_COLOR = {
  active: "success",
  paused: "warning",
  expired: "danger",
} as const satisfies Record<ConnectAccountStatus, ChipColor>;

export const ACCOUNT_POOLS = ["subscription", "api"] as const satisfies readonly ConnectAccountPool[];

export const CEILING_OPTIONS = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10] as const;

export function linkState(link: Pick<ConnectLinkView, "status" | "paused" | "held">): LinkState {
  const status: ConnectLinkStatus = link.status;
  if (status !== "active") return status;
  if (link.paused) return "paused";
  return link.held ? "held" : "active";
}

export function shareState(share: Pick<ConnectShareView, "enabled" | "claimed">): ShareState {
  if (!share.enabled) return "paused";
  return share.claimed ? "active" : "waiting";
}

export function sharedAccountIds(
  accounts: readonly Pick<ShareableAccount, "providerId" | "pool">[],
  selected: readonly string[],
  allowApi: boolean,
): string[] {
  const offered = new Map(accounts.map((account) => [account.providerId, account.pool]));
  return [...new Set(selected)].filter((id) => {
    const pool = offered.get(id);
    return pool === "subscription" || (allowApi && pool === "api");
  });
}

export function reserves(ceiling: number): boolean {
  return ceiling < CONNECT_MAX_CEILING;
}

export function reservePercent(ceiling: number): number {
  return CONNECT_MAX_CEILING - ceiling;
}

const PRIVATE_SUFFIXES = [".local", ".internal", ".lan", ".home.arpa", ".localhost"];
const PRIVATE_IPV4 = /^(?:10\.|127\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/;
const PRIVATE_IPV6 = /^\[(?:::1|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i;

export type InviteTarget = { host: string; secure: boolean; privateAddress: boolean };

export function inviteTarget(url: string): InviteTarget | null {
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  const name = parsed.hostname.toLowerCase();
  const secure = parsed.protocol === "https:";
  const privateAddress =
    name === "localhost" || PRIVATE_SUFFIXES.some((suffix) => name.endsWith(suffix)) || PRIVATE_IPV4.test(name) || PRIVATE_IPV6.test(name);
  return { host: parsed.host, secure, privateAddress };
}

export function upsertConnection<T extends { id: string }>(rows: readonly T[], item: T): T[] {
  const index = rows.findIndex((row) => row.id === item.id);
  return index < 0 ? [item, ...rows] : rows.with(index, item);
}
