import "server-only";
import { createTranslator, type Messages } from "next-intl";
import { loadLocaleMessages } from "@/i18n/messages";
import { notificationSpec } from "@/lib/notifications/catalog";
import type { NotificationCategory, NotificationParams } from "@/types/notifications";

export type NotificationLocale = "en" | "de";

export type NotificationText = {
  render: (type: string, params: NotificationParams) => { title: string; body: string };
  category: (category: NotificationCategory) => string;
};

const AMOUNTS = new Set(["spend", "cap", "usual"]);
const PERCENTS = new Set(["threshold", "usedPct", "ratePct"]);
const PLACEHOLDERS = [
  "alias",
  "actor",
  "account",
  "added",
  "baselineMs",
  "cap",
  "dataset",
  "day",
  "deviceName",
  "entities",
  "label",
  "model",
  "p95Ms",
  "peer",
  "provider",
  "ratePct",
  "reason",
  "removed",
  "requests",
  "scope",
  "spend",
  "threshold",
  "usedPct",
  "username",
  "usual",
  "version",
  "window",
] as const;

const texts = new Map<NotificationLocale, Promise<NotificationText>>();

function shown(name: string, value: unknown): string {
  if (typeof value === "number" && Number.isFinite(value)) {
    if (AMOUNTS.has(name)) return value.toFixed(2);
    if (PERCENTS.has(name)) return String(Math.round(value * 10) / 10);
    return String(value);
  }
  if (Array.isArray(value)) return value.filter((entry) => typeof entry === "string").join(", ");
  return typeof value === "string" ? value.trim() : "";
}

function values(type: string, params: NotificationParams, allTraffic: string): Record<string, string | number> {
  const result: Record<string, string | number> = {};
  for (const name of PLACEHOLDERS) result[name] = shown(name, params[name]) || "…";
  result.model = shown("model", params.model);
  result.account = shown("account", params.account);
  result.days = typeof params.days === "number" ? params.days : 0;
  if (params.scope === "all" || !params.scope) result.scope = allTraffic;
  if (type === "sign_in_new") result.deviceName = shown("deviceName", params.deviceName) || "none";
  if (type === "upstream_exhaustion" && !result.model) result.model = allTraffic;
  return result;
}

const tidy = (value: string) =>
  value
    .replace(/\s+/g, " ")
    .replace(/\s+([:,.)])/g, "$1")
    .trim();

async function build(locale: NotificationLocale): Promise<NotificationText> {
  const messages = (await loadLocaleMessages(locale, { Notifications: true })) as Messages;
  const t = createTranslator({ locale, messages, namespace: "Notifications" });
  const allTraffic = t("fallback.allTraffic");
  return {
    render(type, params) {
      if (!notificationSpec(type)) return { title: t("fallback.title"), body: "" };
      const input = values(type, params, allTraffic);
      return {
        title: t(`types.${type}.title` as never),
        body: tidy(t(`types.${type}.body` as never, input as never)),
      };
    },
    category: (category) => t(`categories.${category}` as never),
  };
}

export function notificationText(locale: NotificationLocale = "en"): Promise<NotificationText> {
  const existing = texts.get(locale);
  if (existing) return existing;
  const created = build(locale);
  texts.set(locale, created);
  created.catch(() => texts.delete(locale));
  return created;
}
