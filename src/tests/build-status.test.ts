import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import {
  buildInfoOf,
  checkDue,
  DEVELOPMENT_BUILD,
  FOCUS_CHECK_GAP_MS,
  reloadRequired,
  UPDATE_RECHECK_MS,
  VERSION_POLL_MS,
} from "@/lib/updates/build-change";
import { importedAs, readJsx, rendersComponent, type JsxNode } from "./support/jsx-source";

const root = fileURLToPath(new URL("../..", import.meta.url));
const components = path.join(root, "src/app/(app)/_components");

function source(file: string) {
  return readFileSync(path.join(components, file), "utf8");
}

test("a different served build asks for a reload, the same build or an unknown answer does not", () => {
  assert.equal(reloadRequired("v2026.10.07.38e8b1b", "v2026.10.09.671389b"), true);
  assert.equal(reloadRequired("dev-2026.10.07.9472612", "v2026.10.07.38e8b1b"), true);
  assert.equal(reloadRequired("v2026.10.07.38e8b1b", "v2026.10.07.38e8b1b"), false);
  assert.equal(reloadRequired("v2026.10.07.38e8b1b", null), false);
});

test("development builds never ask for a reload", () => {
  assert.equal(reloadRequired(DEVELOPMENT_BUILD, DEVELOPMENT_BUILD), false);
  assert.equal(reloadRequired(DEVELOPMENT_BUILD, "v2026.10.07.38e8b1b"), false);
  assert.equal(reloadRequired("v2026.10.07.38e8b1b", DEVELOPMENT_BUILD), false);
});

test("version bodies parse only with a version and a start time", () => {
  assert.deepEqual(buildInfoOf({ version: "v2026.10.07.38e8b1b", startedAt: "2026-10-07T07:46:21.000Z" }), {
    version: "v2026.10.07.38e8b1b",
    startedAt: "2026-10-07T07:46:21.000Z",
  });
  for (const body of [
    null,
    "v1",
    [],
    {},
    { version: "", startedAt: "x" },
    { version: " ", startedAt: "x" },
    { version: "v1" },
    { version: 1, startedAt: "x" },
  ]) {
    assert.equal(buildInfoOf(body), null, JSON.stringify(body));
  }
});

test("checks are due when never run or once their interval has passed", () => {
  const now = 1_000_000_000;
  assert.equal(checkDue(null, now, UPDATE_RECHECK_MS), true);
  assert.equal(checkDue(now - UPDATE_RECHECK_MS, now, UPDATE_RECHECK_MS), true);
  assert.equal(checkDue(now - UPDATE_RECHECK_MS + 1, now, UPDATE_RECHECK_MS), false);
  assert.equal(checkDue(now - 1_000, now, FOCUS_CHECK_GAP_MS), false);
  assert.equal(VERSION_POLL_MS, 30_000);
  assert.equal(UPDATE_RECHECK_MS, 6 * 3_600_000);
});

test("the console polls only the version endpoint and the sidebar carries the update notices", async () => {
  const status = source("build-status.tsx");
  const connection = source("use-build-connection.ts");
  const notice = source("build-notice.tsx");
  assert.match(connection, /fetch\("\/internal-api\/version", \{ cache: "no-store", signal \}\)/);
  assert.match(status, /window\.location\.reload\(\)/);
  assert.match(notice, /rel="noreferrer noopener"/);
  assert.match(notice, /target="_blank"/);

  for (const file of ["console-topbar.tsx", "user-menu.tsx"]) {
    assert.doesNotMatch(source(file), /fetch\(|loadUpdateStatusAction|setInterval/, file);
  }
  assert.equal(importedAs(await readJsx(path.join(components, "user-menu.tsx")), "./build-status", "useBuildStatus"), "useBuildStatus");
  const topbar = await readJsx(path.join(components, "console-topbar.tsx"));
  assert.ok(rendersComponent(topbar, importedAs(topbar, "./live-badge")));
  assert.ok(rendersComponent(topbar, importedAs(topbar, "./user-menu")));

  const sidebar = await readJsx(path.join(components, "sidebar.tsx"));
  assert.ok(rendersComponent(sidebar, importedAs(sidebar, "./build-notice")));
  assert.match(source("user-menu.tsx"), /tCommon\("version.current", \{ version: build.loaded \}\)/);

  const layout = await readJsx(path.join(root, "src/app/(app)/layout.tsx"));
  const provider = layout.elements.filter((element) => element.tag === importedAs(layout, "./_components/build-status"));
  assert.equal(provider.length, 1);
  assert.equal(provider[0]!.attributes.get("version"), "currentBuild()");
  const within = (element: JsxNode): JsxNode[] => [element, ...element.children.flatMap(within)];
  const scope = layout.elements.find((element) => element.tag === importedAs(layout, "./_components/console-scope"));
  assert.ok(scope && within(scope).includes(provider[0]!));
  assert.ok(within(provider[0]!).some((element) => element.tag === "Sidebar"));
});

test("the layout passes user data once and the shell consumes the shared context", async () => {
  const layout = await readJsx(path.join(root, "src/app/(app)/layout.tsx"));
  const userProvider = importedAs(layout, "./_components/console-user");
  for (const field of ["user", "permissions"]) {
    assert.deepEqual(
      layout.elements.filter((element) => element.attributes.has(field)).map((element) => element.tag),
      [userProvider],
    );
  }
  for (const file of ["console-scope.tsx", "console-navigation.tsx", "console-topbar.tsx", "user-menu.tsx"]) {
    const component = await readJsx(path.join(components, file));
    assert.equal(importedAs(component, "./console-user", "useConsoleUser"), "useConsoleUser");
  }
});

test("before the first check both permission levels have a loaded version and no update notice", async () => {
  const { default: BuildStatusProvider, useBuildStatus } = await import("@/app/(app)/_components/build-status");
  const { default: BuildNotice } = await import("@/app/(app)/_components/build-notice");
  const messages = JSON.parse(readFileSync(path.join(root, "lang/en/Common.json"), "utf8"));
  const version = "v2026.10.07.38e8b1b";
  function Status() {
    const status = useBuildStatus();
    assert.equal(status?.update, null);
    assert.equal(status?.liveConnected, false);
    return status?.loaded;
  }
  for (const canReadUpdates of [true, false]) {
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, {
        locale: "en",
        timeZone: "UTC",
        messages: { Common: messages },
        children: createElement(BuildStatusProvider, {
          version,
          canReadUpdates,
          children: [createElement(BuildNotice, { key: "notice", collapsed: false }), createElement(Status, { key: "version" })],
        }),
      }),
    );
    assert.equal(html, version);
  }
});

test("the server status menu and the updates settings credit the project and link to GitHub", async () => {
  const { ProjectCredits, ProjectFacts } = await import("@/app/(app)/_components/project-credits");
  const version = "v2026.10.07.38e8b1b";
  const repository = "https://github.com/nicolaeser/llmhub";
  const linksOf = (locale: "en" | "de", child: ReactElement) => {
    const messages = JSON.parse(readFileSync(path.join(root, `lang/${locale}/Common.json`), "utf8"));
    const html = renderToStaticMarkup(
      createElement(NextIntlClientProvider, { locale, timeZone: "UTC", messages: { Common: messages }, children: child }),
    );
    const links = html.match(/<a [^>]*>/g) ?? [];
    for (const link of links) assert.match(link, /target="_blank" rel="noreferrer noopener"/);
    return { html, hrefs: links.map((link) => /href="([^"]*)"/.exec(link)?.[1]) };
  };

  for (const locale of ["en", "de"] as const) {
    const credits = linksOf(locale, createElement(ProjectCredits));
    assert.match(credits.html, /Nico Laeser/);
    assert.deepEqual(credits.hrefs, ["https://github.com/nicolaeser", `${repository}/blob/main/LICENSE`, repository, `${repository}/issues`]);

    const facts = linksOf(locale, createElement(ProjectFacts, { version }));
    assert.deepEqual(facts.hrefs, [
      `${repository}/releases/tag/${version}`,
      "https://github.com/nicolaeser",
      repository,
      `${repository}/blob/main/LICENSE`,
      `${repository}/releases`,
      `${repository}/issues`,
    ]);
    const local = linksOf(locale, createElement(ProjectFacts, { version: DEVELOPMENT_BUILD }));
    assert.equal(local.hrefs.length, facts.hrefs.length - 1);
    assert.match(local.html, /development/);
  }

  const badge = await readJsx(path.join(components, "live-badge.tsx"));
  assert.ok(rendersComponent(badge, importedAs(badge, "./project-credits", "ProjectCredits")));
  const updates = await readJsx(path.join(root, "src/app/(app)/settings/_components/updates-tab.tsx"));
  assert.ok(rendersComponent(updates, importedAs(updates, "../../_components/project-credits", "ProjectFacts")));
});
