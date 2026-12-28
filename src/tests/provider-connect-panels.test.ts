import assert from "node:assert/strict";
import { test } from "bun:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { sectionMessages } from "@/app/(app)/_components/console-messages";
import ConnectLinks from "@/app/(app)/providers/_components/connect-links";
import ConnectShares from "@/app/(app)/providers/_components/connect-shares";
import { upsertConnection } from "@/app/(app)/providers/_components/connect-view";
import { formats } from "@/i18n/formats";
import { loadLocaleMessages } from "@/i18n/messages";
import type { ConnectLinkView, ConnectShareView } from "@/types/connect";

const createdAt = "2026-07-01T10:00:00Z";
const usage = { requests: 9, tokens: 100, cost: 0.02 };
const link: ConnectLinkView = {
  id: "in",
  label: "Inbound",
  host: "hub.example.test",
  internal: false,
  status: "active",
  error: "",
  hostName: "Peer",
  hostVersion: "",
  usageCeiling: 70,
  paused: false,
  logging: "on",
  pii: "unknown",
  requireNoLogging: true,
  requireNoPii: false,
  held: true,
  holdReason: "logging",
  syncedAt: null,
  checkedAt: null,
  createdAt,
  accounts: [
    { providerId: "api", remoteId: "remote", kind: "openai", pool: "api", account: "Mirror", plan: "", status: "active", enabled: false, usage },
  ],
  usage,
};

const share: ConnectShareView = {
  id: "out",
  label: "Outbound",
  enabled: true,
  usageCeiling: 70,
  settings: { allowApi: false, budget: 0, budgetPeriod: "daily", rpm: 0, logContent: false, inspectPii: true },
  keyId: "key",
  peerName: "",
  peerVersion: "",
  lastSeenAt: null,
  claimed: false,
  refusedAt: null,
  refusedPeer: "",
  logsContent: false,
  inspectsPii: true,
  peerNoLogging: false,
  peerNoPii: false,
  createdAt,
  createdBy: "",
  accounts: [],
  usage,
  budgetUsage: null,
};

async function renderPanels(locale: string, canManage: boolean) {
  const messages = await loadLocaleMessages(locale, {
    Common: ["status", "cancel", "edit", "done", "close", "back", "continue", "loading"],
    ...sectionMessages("/providers", canManage ? ["providers:read", "providers:manage"] : ["providers:read"]),
  });
  const shared = { usageDays: 7, canManage, onChange: () => {} };
  return renderToStaticMarkup(
    createElement(NextIntlClientProvider, {
      locale,
      messages,
      formats,
      timeZone: "UTC",
      onError: (error) => {
        throw error;
      },
      children: createElement(
        Fragment,
        null,
        createElement(ConnectLinks, { ...shared, links: [link] }),
        createElement(ConnectShares, { ...shared, shares: [share], shareable: [], gatewayLogs: false, platformPii: true }),
      ),
    }),
  );
}

test("read-only Connect renders both directions without requesting management translations", async () => {
  for (const locale of ["en", "de"]) {
    const html = await renderPanels(locale, false);
    assert.match(html, /Inbound/);
    assert.match(html, /Outbound/);
    assert.match(html, /Mirror/);
    assert.doesNotMatch(html, /<button/);
    if (locale === "en") {
      assert.match(html, /Held back: logging/);
      assert.match(html, /70% of each limit/);
      assert.match(html, /30% kept for yourself/);
      assert.match(html, /PII inspection unknown/);
    }
  }
});

test("managers see both menus, sync and the correct action for a locally paused mirror", async () => {
  const html = await renderPanels("en", true);
  assert.match(html, /Actions for Inbound/);
  assert.match(html, /Actions for Outbound/);
  assert.match(html, /Sync all/);
  assert.match(html, /Resume Mirror/);
});

test("a returned connection replaces the same row in place and new rows appear first", () => {
  const existing = [{ ...link, id: "first" }, link];
  const updated = { ...link, held: false };
  assert.deepEqual(upsertConnection(existing, updated), [existing[0], updated]);
  assert.deepEqual(
    upsertConnection([share], { ...share, id: "new" }).map((row) => row.id),
    ["new", "out"],
  );
  assert.equal(existing[1], link);
});
