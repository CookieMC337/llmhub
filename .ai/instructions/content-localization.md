---
type: instruction
description: Load for copy, locale files, ICU messages, or next-intl formatter work.
scope: repository
---

# Content and localization

Load when changing `lang/`, `src/i18n/`, or user-visible strings. Load [next-intl-icu.md](../knowledge/next-intl-icu.md) with this Instruction. Canonical API: https://next-intl.dev/docs/usage/translations

## Mandatory rules

- Supported locales are `en` and `de`. Add or rename a key in both `lang/en/` and `lang/de/` in the same change.
- `src/i18n/request.ts` must select only `ROOT_MESSAGES`. Public screens have explicit selections in `src/i18n/public-messages.ts`. For the console, authorize the session and section before loading `shellMessages` and `sectionMessages` from `src/app/(app)/_components/console-messages.ts`. Keep each section's server-only selections in `src/i18n/console/`. Reuse shared key groups from `shared.ts`. OAuth consent uses the permissions the authenticated user may grant. Gate secondary tabs, dialog-only labels, error codes, navigation and shared snippets by their actual permissions. A shared client component must only read keys supplied by its active providers.
- `src/i18n/messages.ts` reads only allowlisted locale files. A selection of `true` includes the whole namespace, so use dotted key lists for mixed audiences. Production may cache immutable locale files. Keep permission selections and rendered responses request-specific. Use `RouteMessages` at the authorized boundary. `MessageProvider` merges parent labels locally. Keep full catalogs and imports out of the client graph. Server-only reports and exports request their own selections.
- Add each `Error.code` and `Security.errors.code` entry to its audience group in both locales. The server composes the selected groups into a single ICU select with the shared fallback. Test both a permitted code and a denied code.
- Must keep language state in ICU messages (`plural`, `selectordinal`, `select`, interpolation) instead of `if`/`switch` that only pick words.
- Must format numbers, dates, relative times, lists, and display names with `useFormatter`/`getFormatter` or ICU `{value, number}` / `{orderDate, date, medium}`.
- Server-rendered documents (usage PDF, request-log PDF and Markdown) take a display context from `src/lib/export/display.ts`: `requestDisplay()` from the console cookies, `explicitDisplay(locale, timeZone)` for app requests. Notification titles and bodies use the `Notifications` namespace through `createTranslator` (`src/lib/notifications/text.ts`): the feed renders English, push renders the device locale.
- Must not call `toLocaleString`, `toLocaleDateString`, `toLocaleTimeString`, or construct `Intl.NumberFormat` / `Intl.DateTimeFormat` / `Intl.ListFormat` / `Intl.RelativeTimeFormat` / `Intl.DisplayNames` in UI or request-scoped server rendering.
- Must map finite message lists to explicit keys in the component. Do not use `t.raw()` arrays for copy that needs ICU.
- Must use `t.rich` for inline React markup, `t.markup` only for string HTML, and `t.raw` only for unparsed JSON.
- Must keep ICU argument names, plural/select branches, and rich tags identical across locales.
- Must keep `if` only for control flow (empty vs populated UI, auth, business rules), not for choosing a label.
- Named formats live in `src/i18n/formats.ts` and must be returned from `getRequestConfig`. Spend, budgets, and costs use `money` (2 decimals, and one significant digit below a cent through `roundingPriority: "morePrecision"`, so 96.1 reads `$96.10` and 0.0012 reads `$0.001`); per-token prices use `price` (up to 8 decimals); whole-dollar presets use `currencyWhole`. Show amounts with `tabular-nums`. HeroUI fields (`NumberField` `formatOptions`, date fields) format through React Aria, which follows the `I18nProvider` that `AppProviders` sets to the next-intl locale; without it they used the browser language and disagreed with `useFormatter` text next to them.
- German copy must reuse the console's established terms, anchored in `lang/de/Sidebar.json`: Unternehmen (not Firma), Abteilung, Konsolen-Benutzer, API-Keys (not Schlüssel), Anbieter (not Provider), Leitplanken, Wissensbasen, Nutzung, Protokolle, Anfragen, Ausgaben. Admin terms: Inhaber for the owner account created by setup (not Owner), Admin for the role template, Rolle and Berechtigung (not Recht), Identitätsanbieter for the SSO provider. Search `lang/de/` for an existing term before coining a new one.

## Validation

`bun run i18n:check` and `bun run test src/tests/route-messages.test.ts src/tests/public-message-access.test.ts src/tests/scoped-controls.test.ts src/tests/overview-dashboard.test.ts`. Inspect the anonymous and restricted HTML and Flight responses for excluded keys. Compare English and German key trees and exercise changed surfaces in both locales.
