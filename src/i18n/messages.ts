import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import type { Messages } from "next-intl";
import { pickLocale, type AppLocale } from "./locale-cookie";

export const NAMESPACES = [
  "Account",
  "ApiRef",
  "AppConnect",
  "Auth",
  "Budgets",
  "Chat",
  "ChatThread",
  "Common",
  "Companies",
  "Connect",
  "Developer",
  "Embed",
  "Error",
  "GlobalError",
  "Guardrails",
  "HubConnect",
  "Integrations",
  "Keys",
  "Knowledge",
  "KnowledgeCrawl",
  "KnowledgeSync",
  "KnowledgeVector",
  "Logs",
  "Markdown",
  "Markups",
  "Mcp",
  "McpAccess",
  "ModelBulk",
  "ModelCatalog",
  "ModelTemplates",
  "Models",
  "Notifications",
  "OAuth",
  "Overview",
  "Playground",
  "ProviderHealth",
  "Providers",
  "Roles",
  "Security",
  "Settings",
  "Setup",
  "Sidebar",
  "SubAdd",
  "Subscriptions",
  "Usage",
  "Users",
] as const;

export type MessageNamespace = (typeof NAMESPACES)[number];
export type MessageSelection = Partial<Record<MessageNamespace, true | readonly string[]>>;
type Dictionary = Record<string, unknown>;

const catalogs = new Map<string, Promise<Dictionary>>();

function isDictionary(value: unknown): value is Dictionary {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeKey(key: string) {
  return key !== "__proto__" && key !== "constructor" && key !== "prototype";
}

function overlay(base: Dictionary, additions: Dictionary): Dictionary {
  const result = { ...base };
  for (const [key, value] of Object.entries(additions)) {
    if (!safeKey(key)) continue;
    const previous = result[key];
    result[key] = isDictionary(value) && isDictionary(previous) ? overlay(previous, value) : value;
  }
  return result;
}

async function readCatalog(locale: AppLocale, namespace: MessageNamespace) {
  const raw = await readFile(path.join(process.cwd(), "lang", locale, namespace + ".json"), "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (!isDictionary(parsed)) throw new Error("Invalid translation catalog");
  return parsed;
}

const readCachedCatalog = cache((locale: AppLocale, namespace: MessageNamespace) => {
  const key = locale + ":" + namespace;
  const previous = catalogs.get(key);
  if (previous) return previous;
  const loaded = readCatalog(locale, namespace);
  if (process.env.NODE_ENV === "production") {
    catalogs.set(key, loaded);
    loaded.catch(() => catalogs.delete(key));
  }
  return loaded;
});

const loadCatalog = cache(async (locale: AppLocale, namespace: MessageNamespace) => {
  const english = readCachedCatalog("en", namespace);
  if (locale === "en") return english;
  const [base, translated] = await Promise.all([english, readCachedCatalog(locale, namespace).catch(() => null)]);
  return translated ? overlay(base, translated) : base;
});

function project(catalog: Dictionary, keys: readonly string[]): Dictionary {
  const messages: Dictionary = {};
  const nested = new Map<string, string[]>();
  for (const key of keys) {
    const [head, ...rest] = key.split(".");
    if (!safeKey(head) || !Object.hasOwn(catalog, head)) throw new Error(`Unknown translation key: ${key}`);
    if (rest.length === 0) messages[head] = catalog[head];
    else {
      const paths = nested.get(head) ?? [];
      paths.push(rest.join("."));
      nested.set(head, paths);
    }
  }
  for (const [head, paths] of nested) {
    if (Object.hasOwn(messages, head)) continue;
    const child = catalog[head];
    if (!isDictionary(child)) throw new Error(`Invalid translation group: ${head}`);
    messages[head] = project(child, paths);
  }
  return messages;
}

function errorSelect(groups: Dictionary): string {
  const options = new Map<string, string>();
  for (const group of Object.values(groups)) {
    if (!isDictionary(group)) throw new Error("Invalid error message group");
    for (const [code, text] of Object.entries(group)) {
      if (typeof text !== "string" || options.has(code)) throw new Error(`Invalid error message: ${code}`);
      options.set(code, `${code} {${text}}`);
    }
  }
  if (!options.has("other")) throw new Error("Missing fallback error message");
  return `{code, select, ${Array.from(options.values()).join(" ")}}`;
}

function messagesFor(namespace: MessageNamespace, catalog: Dictionary, selection: true | readonly string[]) {
  const messages = selection === true ? catalog : project(catalog, selection);
  if (namespace === "Error" && isDictionary(messages.code)) return { ...messages, code: errorSelect(messages.code) };
  if (namespace === "Security" && isDictionary(messages.errors) && isDictionary(messages.errors.code)) {
    return { ...messages, errors: { ...messages.errors, code: errorSelect(messages.errors.code) } };
  }
  return messages;
}

export async function loadLocaleMessages(requestedLocale: string, selection: MessageSelection): Promise<Messages> {
  const locale = pickLocale([requestedLocale], "en");
  const selected = await Promise.all(
    Object.entries(selection).map(async ([name, keys]) => {
      const namespace = NAMESPACES.find((known) => known === name);
      if (!namespace || !keys) throw new Error("Unknown translation namespace");
      if (keys !== true && keys.length === 0) return [namespace, {}] as const;
      const catalog = await loadCatalog(locale, namespace);
      return [namespace, messagesFor(namespace, catalog, keys)] as const;
    }),
  );
  return Object.fromEntries(selected);
}
