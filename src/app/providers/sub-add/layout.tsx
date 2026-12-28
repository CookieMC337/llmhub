import type { Metadata } from "next";
import { createTranslator } from "next-intl";
import { PUBLIC_MESSAGES } from "@/i18n/public-messages";
import { loadLocaleMessages } from "@/i18n/messages";
import RouteMessages from "@/i18n/route-messages";
import { getLocale, getTranslations } from "next-intl/server";
import BrandMark from "@/components/brand/brand-mark";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  const messages = await loadLocaleMessages(locale, { SubAdd: ["metaTitle"] });
  const t = createTranslator({ locale, messages, namespace: "SubAdd" });
  return {
    title: t("metaTitle"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default async function SubAddLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("Common");
  return (
    <main className="flex flex-1 flex-col items-center bg-background px-4 py-16 text-foreground">
      <div className="w-full max-w-xl space-y-6">
        <div className="flex items-center gap-2.5">
          <BrandMark />
          <span className="text-sm font-semibold tracking-tight">{t("appName")}</span>
        </div>
        <RouteMessages selection={PUBLIC_MESSAGES.subAdd}>{children}</RouteMessages>
      </div>
    </main>
  );
}
