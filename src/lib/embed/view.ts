import "server-only";
import { createFormatter, createTranslator, type Messages } from "next-intl";
import { formats } from "@/i18n/formats";
import { appLocaleOf, type AppLocale } from "@/i18n/locale-cookie";
import { loadLocaleMessages } from "@/i18n/messages";
import { EMBED_METRIC_SPECS } from "@/lib/embed/catalog";
import type { EmbedConfig, EmbedMetric, EmbedSnapshot } from "@/types/embed";

export type EmbedTone = "accent" | "warning" | "danger";

export type EmbedSpark = { line: string; area: string };

export type EmbedView =
  | {
      state: "ok";
      label: string;
      value: number;
      text: string;
      hint: string;
      meter: number | null;
      tone: EmbedTone;
      spark: EmbedSpark | null;
    }
  | { state: "unavailable"; label: string; hint: string };

export type EmbedCopy = {
  locale: AppLocale;
  label: (config: Pick<EmbedConfig, "metric" | "title">) => string;
  view: (config: EmbedConfig, snapshot: EmbedSnapshot, now: number) => EmbedView;
  unavailable: string;
};

export const SPARK_HEIGHT = 32;
const SPARK_WIDTH = 100;
const SPARK_PADDING = 2;
const USAGE_METERS: readonly EmbedMetric[] = ["company_budget", "subscription_usage"];

export function acceptedLocale(header: string | null): AppLocale {
  const ranked = (header ?? "")
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const quality = params.map((param) => /^\s*q=([0-9.]+)\s*$/.exec(param)?.[1]).find(Boolean);
      return { tag: (tag ?? "").toLowerCase(), quality: quality === undefined ? 1 : Number(quality), index };
    })
    .filter((entry) => entry.tag && entry.quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index);
  for (const entry of ranked) {
    const locale = appLocaleOf(entry.tag.split("-")[0]);
    if (locale) return locale;
  }
  return "en";
}

export function sparkPaths(series: readonly number[]): EmbedSpark | null {
  if (series.length < 2) return null;
  const max = Math.max(...series, 0);
  const span = SPARK_HEIGHT - SPARK_PADDING * 2;
  const points = series.map((value, index) => {
    const x = (index / (series.length - 1)) * SPARK_WIDTH;
    const y = max > 0 ? SPARK_PADDING + span - (Math.max(0, value) / max) * span : SPARK_PADDING + span;
    return `${round(x)},${round(y)}`;
  });
  const line = `M${points.join("L")}`;
  return { line, area: `${line}L${SPARK_WIDTH},${SPARK_HEIGHT}L0,${SPARK_HEIGHT}Z` };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function meterTone(metric: EmbedMetric, ratio: number | null): EmbedTone {
  if (ratio === null || !USAGE_METERS.includes(metric)) return "accent";
  if (ratio >= 1) return "danger";
  return ratio >= 0.8 ? "warning" : "accent";
}

const copies = new Map<AppLocale, Promise<EmbedCopy>>();

export function embedCopy(locale: AppLocale): Promise<EmbedCopy> {
  let copy = copies.get(locale);
  if (!copy) {
    copy = buildCopy(locale);
    copies.set(locale, copy);
    copy.catch(() => copies.delete(locale));
  }
  return copy;
}

async function buildCopy(locale: AppLocale): Promise<EmbedCopy> {
  const messages = (await loadLocaleMessages(locale, { Embed: true })) as Messages;
  const t = createTranslator({ locale, messages, namespace: "Embed", formats });
  const label = (config: Pick<EmbedConfig, "metric" | "title">) => config.title || t(`metrics.${config.metric}.label`);
  const unavailable = t("unavailable");

  function hint(config: EmbedConfig, snapshot: Extract<EmbedSnapshot, { state: "ok" }>, now: number): string {
    const format = createFormatter({ locale, formats, timeZone: "UTC", now: new Date(now) });
    const reading = snapshot.reading;
    const resets = reading.resetsAt ? format.relativeTime(new Date(reading.resetsAt), new Date(now)) : null;
    switch (config.metric) {
      case "spend":
      case "requests":
      case "tokens":
      case "error_rate":
        return t(`periods.${config.period}`);
      case "active_keys":
        return t("hints.keys", { total: reading.total ?? 0 });
      case "providers_online":
        return t("hints.providers", { total: reading.total ?? 0 });
      case "company_budget":
        if (!reading.total) return t("hints.budgetNone");
        return resets ? t("hints.budgetResets", { cap: reading.total, resets }) : t("hints.budget", { cap: reading.total });
      case "subscription_usage":
        return resets ? t("hints.subscriptionResets", { resets }) : t("hints.subscription");
    }
  }

  return {
    locale,
    label,
    unavailable,
    view(config, snapshot, now) {
      if (snapshot.state !== "ok") return { state: "unavailable", label: label(config), hint: unavailable };
      const format = createFormatter({ locale, formats, timeZone: "UTC" });
      const reading = snapshot.reading;
      const numberFormat = EMBED_METRIC_SPECS[config.metric].format;
      const ratio = reading.ratio ?? null;
      return {
        state: "ok",
        label: label(config),
        value: reading.value,
        text: format.number(reading.value, numberFormat),
        hint: hint(config, snapshot, now),
        meter: config.visual === "meter" && ratio !== null ? Math.min(1, Math.max(0, ratio)) : null,
        tone: meterTone(config.metric, ratio),
        spark: config.visual === "sparkline" && reading.series ? sparkPaths(reading.series) : null,
      };
    },
  };
}
