import "server-only";
import type { ReactNode } from "react";
import { getLocale } from "next-intl/server";
import MessageProvider from "./message-provider";
import { loadLocaleMessages, type MessageSelection } from "./messages";

export default async function RouteMessages({ selection, children }: { selection: MessageSelection; children: ReactNode }) {
  const messages = await loadLocaleMessages(await getLocale(), selection);
  return <MessageProvider messages={messages}>{children}</MessageProvider>;
}
