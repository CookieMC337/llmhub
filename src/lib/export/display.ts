import "server-only";
import { createFormatter, createTranslator } from "next-intl";
import { getLocale, getNow, getTimeZone } from "next-intl/server";
import { formats } from "@/i18n/formats";
import { loadLocaleMessages, NAMESPACES } from "@/i18n/messages";
import type { DisplayContext, DisplayLocale } from "@/types/i18n";

export async function requestDisplay(): Promise<DisplayContext> {
  const [locale, timeZone, now] = await Promise.all([getLocale(), getTimeZone(), getNow()]);
  return display(locale, timeZone, now);
}

export async function explicitDisplay(locale: DisplayLocale, timeZone: string): Promise<DisplayContext> {
  return display(locale, timeZone, new Date());
}

function display(locale: string, timeZone: string, now: Date): DisplayContext {
  return {
    translator: async (namespace) => {
      const root = NAMESPACES.find((name) => name === namespace.split(".")[0]);
      if (!root) throw new Error("Unknown document namespace");
      const messages = await loadLocaleMessages(locale, { [root]: true });
      return createTranslator({ locale, messages, formats, timeZone, now, namespace });
    },
    format: createFormatter({ locale, formats, timeZone, now }),
    now,
  };
}
