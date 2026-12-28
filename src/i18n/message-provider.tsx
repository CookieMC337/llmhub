"use client";

import { useMemo, type ReactNode } from "react";
import { NextIntlClientProvider, useLocale, useMessages, type Messages } from "next-intl";

export default function MessageProvider({ messages, children }: { messages: Messages; children: ReactNode }) {
  const inherited = useMessages();
  const locale = useLocale();
  const merged = useMemo(() => {
    const next = { ...inherited, ...messages };
    for (const namespace of ["Common", "Error"]) {
      if (inherited[namespace] && messages[namespace]) {
        next[namespace] = { ...inherited[namespace], ...messages[namespace] };
      }
    }
    return next;
  }, [inherited, messages]);
  return (
    <NextIntlClientProvider locale={locale} messages={merged}>
      {children}
    </NextIntlClientProvider>
  );
}
