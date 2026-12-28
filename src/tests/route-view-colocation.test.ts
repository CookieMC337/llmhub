import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, onTestFinished } from "bun:test";
import { fileURLToPath } from "node:url";
import {
  importersOf,
  isReExportOnly,
  passThroughComponents,
  routeOwnersOf,
  isAllowedAppTsx,
  isForbiddenAppViewFile,
  isForbiddenAppViewTsx,
  isRouteColocatedView,
  isWholePageExtractName,
  listForbiddenAppViewFiles,
  listSourceFiles,
  listWholePageExtractFiles,
  moduleSpecifiers,
  routeKey,
} from "./route-view-policy";

const root = fileURLToPath(new URL("../..", import.meta.url));
const srcRoot = path.join(root, "src");
const appRoot = path.join(srcRoot, "app");
const componentsRoot = path.join(srcRoot, "components");
const read = (file: string) => readFileSync(file, "utf8");

function walkFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...walkFiles(full));
    else if (entry.isFile()) found.push(full);
  }
  return found;
}

test("allows Next special files and route actions only", () => {
  assert.equal(isForbiddenAppViewTsx("page.tsx"), false);
  assert.equal(isForbiddenAppViewTsx("layout.tsx"), false);
  assert.equal(isForbiddenAppViewTsx("_action.tsx"), true);
  assert.equal(isForbiddenAppViewTsx("_actions.tsx"), true);
  assert.equal(isAllowedAppTsx("_action.ts"), true);
  assert.equal(isAllowedAppTsx("_actions.ts"), false);
  assert.equal(isAllowedAppTsx("icon.tsx"), true);
  assert.equal(isForbiddenAppViewTsx("Foo.tsx"), true);
  assert.equal(isForbiddenAppViewTsx("shared.tsx"), true);
  assert.equal(isForbiddenAppViewTsx("account-shell.tsx"), true);
});

test("walker allows _components and flags other view modules", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "route-view-policy-"));
  onTestFinished(() => rmSync(tmp, { recursive: true, force: true }));
  mkdirSync(path.join(tmp, "projects", "_components"), { recursive: true });
  writeFileSync(path.join(tmp, "page.tsx"), "export default function Page() {}");
  writeFileSync(path.join(tmp, "_action.ts"), "export async function action() {}");
  writeFileSync(path.join(tmp, "_action.tsx"), "export async function action() {}");
  writeFileSync(path.join(tmp, "projects", "_components", "projects-view.tsx"), "export function ProjectsView() { return null; }");
  writeFileSync(path.join(tmp, "projects", "Extra.tsx"), "export function Extra() { return null; }");
  const violations = listForbiddenAppViewFiles(tmp).map((file) => path.relative(tmp, file));
  assert.deepEqual(violations, ["_action.tsx", path.join("projects", "Extra.tsx")]);
  assert.equal(isRouteColocatedView(path.join(tmp, "projects", "_components", "projects-view.tsx")), true);
  assert.equal(isForbiddenAppViewFile(path.join(tmp, "projects", "_components", "projects-view.tsx")), false);
  assert.equal(isForbiddenAppViewFile(path.join(tmp, "_action.ts")), false);
  for (const name of ["_actions.ts", "actions.ts", "helpers.ts", "view.ts", "route.tsx"]) {
    assert.equal(isForbiddenAppViewFile(path.join(tmp, name)), true, name);
  }
  for (const name of ["route.ts", "robots.ts", "sitemap.ts", "icon.ts", "opengraph-image.tsx"]) {
    assert.equal(isForbiddenAppViewFile(path.join(tmp, name)), false, name);
  }
});

test("src/app keeps route-only source inside Next special files, _action.ts and _components", () => {
  const violations = listForbiddenAppViewFiles(appRoot).map((file) => path.relative(root, file));
  assert.deepEqual(violations, []);
});

test("colocated _components files use kebab-case names", () => {
  const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(?:ts|tsx)$/;
  const files = walkFiles(appRoot).filter((file) => file.split(path.sep).includes("_components"));
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.match(path.basename(file), kebab);
  }
});

test("predicate flags whole-page extracts in _components", () => {
  assert.equal(isWholePageExtractName("keys-page.tsx"), true);
  assert.equal(isWholePageExtractName("setup-page.ts"), true);
  assert.equal(isWholePageExtractName("login-form.tsx"), false);
  assert.equal(isWholePageExtractName("account-shell.tsx"), false);
});

test("walker flags colocated *-page modules", () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "route-view-page-"));
  onTestFinished(() => rmSync(tmp, { recursive: true, force: true }));
  mkdirSync(path.join(tmp, "projects", "_components"), { recursive: true });
  writeFileSync(path.join(tmp, "projects", "_components", "projects-page.tsx"), "export default function ProjectsPage() { return null; }");
  writeFileSync(path.join(tmp, "projects", "_components", "project-form.tsx"), "export default function ProjectForm() { return null; }");
  const extracts = listWholePageExtractFiles(tmp).map((file) => path.relative(tmp, file));
  assert.deepEqual(extracts, [path.join("projects", "_components", "projects-page.tsx")]);
});

test("src/app _components has no whole-page *-page modules", () => {
  const extracts = listWholePageExtractFiles(appRoot).map((file) => path.relative(root, file));
  assert.deepEqual(extracts, []);
});

test("console layout wraps Sidebar from colocated _components", () => {
  const layout = readFileSync(path.join(appRoot, "(app)", "layout.tsx"), "utf8");
  assert.match(layout, /from "\.\/_components\/sidebar"/);
  assert.match(layout, /<Sidebar[\s>]/);
  assert.doesNotMatch(layout, /function Sidebar/);
});

test("pages import colocated views and keep auth/data/composition", () => {
  const login = readFileSync(path.join(appRoot, "account", "login", "page.tsx"), "utf8");
  const register = readFileSync(path.join(appRoot, "account", "register", "page.tsx"), "utf8");
  const forgot = readFileSync(path.join(appRoot, "account", "forgot-password", "page.tsx"), "utf8");
  const reset = readFileSync(path.join(appRoot, "account", "reset-password", "page.tsx"), "utf8");
  const setup = readFileSync(path.join(appRoot, "internal-api", "setup", "page.tsx"), "utf8");
  const apiRef = readFileSync(path.join(appRoot, "(app)", "developer", "_components", "api-tab.tsx"), "utf8");
  const usageComponents = path.join(appRoot, "(app)", "usage", "_components");
  const usage = read(path.join(usageComponents, "overview-tab.tsx"));
  const explorerControls = read(path.join(usageComponents, "explorer-controls.tsx"));
  const usageFilters = read(path.join(usageComponents, "usage-filters.tsx"));

  assert.match(login, /"use client"/);
  assert.match(login, /from "\.\/_components\/password-step"/);
  assert.match(login, /loginContextAction/);
  assert.doesNotMatch(login, /Suspense|export \{ default \} from/);

  for (const page of [register, forgot, reset]) {
    assert.match(page, /"use client"/);
    assert.match(page, /AccountShell/);
    assert.doesNotMatch(page, /Suspense|export \{ default \} from/);
  }
  assert.match(reset, /useSearchParam\("token"\)/);

  assert.match(setup, /"use client"/);
  assert.match(setup, /createFirstAdminAction/);
  assert.doesNotMatch(setup, /export \{ default \} from/);

  assert.match(apiRef, /from "@\/components\/console\/copy-button"/);
  assert.match(apiRef, /from "\.\/try-endpoint"/);
  assert.match(usage, /from "\.\/usage-charts"/);
  for (const controls of [usage, explorerControls]) assert.match(controls, /from "\.\/usage-filters"/);
  assert.match(usageFilters, /from "@\/components\/console\/search-select"/);
  assert.doesNotMatch(apiRef, /function CopyButton/);
  assert.doesNotMatch(usageFilters, /function FilterSelect/);
});

test("pages do not stub an EntirePage from src/components", () => {
  const pages = walkFiles(appRoot).filter((file) => path.basename(file) === "page.tsx");
  assert.ok(pages.length > 0);
  for (const file of pages) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /export \{ default \} from/);
    assert.doesNotMatch(source, /from ["']@\/components\/[^"']*(?:Page|page)["']/);
  }
});

test("shared shells stay in app _components, not src/components", () => {
  assert.equal(existsSync(path.join(appRoot, "account", "_components", "account-shell.tsx")), true);
  assert.equal(existsSync(path.join(appRoot, "(app)", "_components", "sidebar.tsx")), true);
  const componentsRoot = path.join(root, "src", "components");
  for (const name of [
    "AccountShell.tsx",
    "Sidebar.tsx",
    "site/account/AccountShell.tsx",
    "Provider/AppProviders.tsx",
    "Provider/ThemeSwitcher.tsx",
    "provider/app-providers.tsx",
  ]) {
    assert.equal(existsSync(path.join(componentsRoot, name)), false, name);
  }
});

test("route-only views are not in src/components", () => {
  const componentsRoot = path.join(root, "src", "components");
  for (const name of ["login-form.tsx", "register-form.tsx", "setup-form.tsx", "copy-button.tsx", "filter-select.tsx", "try-endpoint.tsx"]) {
    assert.equal(existsSync(path.join(componentsRoot, name)), false, name);
  }
});

test("one shared CopyButton owns clipboard writes", () => {
  assert.equal(existsSync(path.join(appRoot, "(app)", "developer", "_components", "copy-button.tsx")), false);
  const writers = [...listSourceFiles(appRoot), ...listSourceFiles(componentsRoot)].filter((file) => read(file).includes("navigator.clipboard"));
  assert.deepEqual(
    writers.map((file) => path.relative(root, file)),
    [path.join("src", "components", "console", "copy-button.tsx")],
  );
});

test("settings tabs share SettingSection from the settings route", () => {
  assert.equal(existsSync(path.join(componentsRoot, "console", "setting-fields.tsx")), false);
  for (const slug of ["admin-settings", "cache", "logging"]) {
    assert.equal(existsSync(path.join(appRoot, "(app)", slug)), false, slug);
  }
  for (const tab of ["general", "updates", "sign-in", "storage", "logging", "archive", "cache", "catalog"]) {
    const source = read(path.join(appRoot, "(app)", "settings", "_components", `${tab}-tab.tsx`));
    assert.match(source, /from "\.\/setting-fields"/, tab);
    assert.match(source, /<SettingSection\b/, tab);
  }
});

test("action errors toast through useErrorToast", () => {
  const offenders = [...listSourceFiles(appRoot), ...listSourceFiles(componentsRoot)].filter((file) =>
    /toast\.danger\(tError\(/.test(read(file)),
  );
  assert.deepEqual(
    offenders.map((file) => path.relative(root, file)),
    [path.join("src", "components", "console", "use-error-toast.ts")],
  );
});

test("does not keep a src/lib/route-view-policy twin", () => {
  assert.equal(existsSync(path.join(root, "src/lib/route-view-policy.ts")), false);
  assert.equal(existsSync(path.join(root, "src/lib/ui")), false);
  assert.equal(existsSync(path.join(root, "src/tests/route-view-policy.ts")), true);
});

test("src/components domain folders are lowercase when present", () => {
  const componentsRoot = path.join(root, "src", "components");
  if (!existsSync(componentsRoot)) return;
  const dirs = readdirSync(componentsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  for (const name of dirs) {
    assert.equal(name, name.toLowerCase());
    assert.notEqual(name, "_components");
    assert.notEqual(name, "Provider");
  }
});

test("routeKey groups a route with its colocated _components", () => {
  assert.equal(routeKey(srcRoot, path.join(appRoot, "(app)", "users", "page.tsx")), "app/(app)/users");
  assert.equal(routeKey(srcRoot, path.join(appRoot, "(app)", "users", "_components", "user-dialogs.tsx")), "app/(app)/users");
  assert.equal(routeKey(srcRoot, path.join(appRoot, "(app)", "_components", "sidebar.tsx")), "app/(app)");
  assert.equal(routeKey(srcRoot, path.join(componentsRoot, "console", "page-header.tsx")), "components");
});

test("moduleSpecifiers reads static, re-export, and dynamic imports", async () => {
  assert.deepEqual(
    await moduleSpecifiers('import A from "@/a";\nimport { b } from "./b";\nexport { c } from "../c";\nconst d = await import("@/d");'),
    ["@/a", "./b", "../c", "@/d"],
  );
});

test("src/components holds only UI shared by more than one route", async () => {
  const importers = await importersOf(srcRoot, read);
  const ownersOf = routeOwnersOf(srcRoot, importers);
  const files = listSourceFiles(componentsRoot);
  assert.ok(files.length > 0);
  for (const file of files) {
    const owners = new Set(ownersOf(file));
    const shared = owners.size >= 2;
    assert.ok(shared, `${path.relative(root, file)} is used by ${[...owners].join(", ") || "nothing"}; move it into that route's _components/`);
  }
});

test("root src/app/_components serves only the root layout", async () => {
  const importers = await importersOf(srcRoot, read);
  const dir = path.join(appRoot, "_components");
  for (const file of existsSync(dir) ? listSourceFiles(dir) : []) {
    for (const importer of importers(file)) {
      assert.equal(
        path.dirname(importer),
        appRoot,
        `${path.relative(root, file)} is imported by ${path.relative(root, importer)}; shared UI belongs in src/components/<domain>/`,
      );
    }
  }
});

test("route _components are not imported from another route", async () => {
  const importers = await importersOf(srcRoot, read);
  for (const file of listSourceFiles(appRoot).filter(isRouteColocatedView)) {
    const owner = routeKey(srcRoot, file);
    for (const importer of importers(file)) {
      const from = routeKey(srcRoot, importer);
      assert.ok(
        from === owner || from.startsWith(`${owner}/`),
        `${path.relative(root, importer)} imports ${path.relative(root, file)} across routes; move it to src/components/<domain>/`,
      );
    }
  }
});

test("no re-export twins in src/app or src/components", async () => {
  const files = [...listSourceFiles(appRoot), ...listSourceFiles(componentsRoot)];
  const reExports = await Promise.all(files.map((file) => isReExportOnly(read(file))));
  for (const [index, file] of files.entries()) {
    assert.equal(reExports[index], false, `${path.relative(root, file)} only re-exports another module`);
  }
});

test("moved shared UI lives in src/components domain folders", () => {
  for (const rel of [
    "brand/brand-mark.tsx",
    "console/page-header.tsx",
    "console/empty-state.tsx",
    "console/stat-card.tsx",
    "console/confirm-dialog.tsx",
    "budget/budget-dialog.tsx",
    "budget/boost-dialog.tsx",
    "keys/key-dialog.tsx",
    "keys/key-mcp-dialog.tsx",
    "keys/access-window-fields.tsx",
    "keys/key-binding.ts",
  ]) {
    assert.equal(existsSync(path.join(componentsRoot, rel)), true, rel);
  }
  for (const name of ["key-dialog.tsx", "key-mcp-dialog.tsx", "access-window-fields.tsx", "key-binding.ts"]) {
    assert.equal(existsSync(path.join(appRoot, "(app)", "keys", "_components", name)), false, name);
  }
  for (const name of ["brand-mark.tsx", "page-header.tsx", "empty-state.tsx", "stat-card.tsx", "confirm-dialog.tsx", "budget-dialog.tsx"]) {
    assert.equal(existsSync(path.join(appRoot, "_components", name)), false, name);
  }
  assert.equal(existsSync(path.join(appRoot, "(app)", "companies", "_components", "boost-dialog.tsx")), false);
});

test("shared key UI takes its server actions as props instead of importing a route action", async () => {
  for (const file of listSourceFiles(path.join(componentsRoot, "keys"))) {
    for (const specifier of await moduleSpecifiers(read(file))) {
      assert.doesNotMatch(specifier, /_action|^@\/app\//, `${path.relative(root, file)} imports ${specifier}`);
    }
  }
});

test("every console page has a loading view and every route group has an error boundary", () => {
  const consoleRoot = path.join(appRoot, "(app)");
  const withoutLoading = walkFiles(consoleRoot)
    .filter((file) => path.basename(file) === "page.tsx")
    .map((file) => path.dirname(file))
    .filter((dir) => dir !== consoleRoot && !existsSync(path.join(dir, "loading.tsx")))
    .map((dir) => path.relative(root, dir));
  assert.deepEqual(withoutLoading, []);
  for (const rel of ["(app)/error.tsx", "account/error.tsx", "providers/sub-add/error.tsx", "global-error.tsx"]) {
    assert.equal(existsSync(path.join(appRoot, rel)), true, rel);
  }
});

test("moduleSpecifiers parses actual dependencies rather than comments or strings", async () => {
  assert.deepEqual(
    await moduleSpecifiers(
      `
    // import Ignored from "./comment";
    const example = 'import Ignored from "./string"';
    import "./side-effect";
    import type { Props } from "./types";
    export * as things from "./things";
    const view = import(` +
        "`./lazy`" +
        `);
    const unknown = import(variable);
  `,
    ),
    ["./side-effect", "./types", "./things", "./lazy"],
  );
});

test("import graph resolves aliases, relative paths, extensions and directory indexes", async () => {
  const src = mkdtempSync(path.join(os.tmpdir(), "route-owners-"));
  onTestFinished(() => rmSync(src, { recursive: true, force: true }));
  const put = (file: string, source: string) => {
    const full = path.join(src, file);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, source);
    return full;
  };
  const leaf = put("components/domain/leaf.tsx", 'import "./cycle";');
  put("components/domain/cycle.ts", 'import "./leaf";');
  const index = put("components/domain/index.ts", 'export { Leaf } from "./leaf";');
  const unused = put("components/domain/unused.tsx", "export const Unused = () => null;");
  put("app/projects/page.tsx", 'import { Leaf } from "@/components/domain";');
  put("app/projects/_components/form.tsx", 'import { Leaf } from "../../../components/domain/index.ts";');
  put("tests/ignored.ts", 'import "@/components/domain/unused";');
  put("generated/ignored.ts", 'import "@/components/domain/unused";');
  let importers = await importersOf(src, read);
  assert.deepEqual(
    importers(index)
      .map((file) => path.relative(src, file))
      .sort(),
    [path.join("app", "projects", "_components", "form.tsx"), path.join("app", "projects", "page.tsx")],
  );
  assert.deepEqual(routeOwnersOf(src, importers)(leaf), ["app/projects"]);
  assert.deepEqual(routeOwnersOf(src, importers)(unused), []);
  put("app/teams/page.tsx", 'const leaf = import("@/components/domain/leaf.tsx");');
  importers = await importersOf(src, read);
  assert.deepEqual(routeOwnersOf(src, importers)(leaf), ["app/projects", "app/teams"]);
});

test("re-export detection handles directives, comments and imported aliases", async () => {
  for (const source of [
    '"use client"; /* forwarding */ export { default } from "./view";',
    'export * as Views from "./view";',
    'import View from "./view"; export default View;',
    'import { View } from "./view"; export { View };',
  ])
    assert.equal(await isReExportOnly(source), true, source);
  for (const source of [
    'import View from "./view"; export default function Page() { return <View />; }',
    'export const title = "Projects";',
    "export type Props = { id: string };",
    '"use client";',
  ])
    assert.equal(await isReExportOnly(source), false, source);
});

test("pass-through detection catches pages and mapping-only components", async () => {
  assert.deepEqual(
    await passThroughComponents(`
    export default function Page(props: Props) { return (<Dashboard {...props} />); }
    export const AgentTile = ({ agent }: Props) => <IconTile icon={icons[agent]} />;
    const Hint = function () { return <Notice />; };
  `),
    ["Page", "AgentTile", "Hint"],
  );
  assert.deepEqual(
    await passThroughComponents(`
    export default function Page() { const data = useData(); return <List data={data} />; }
    function Shell({ children }: Props) { return <Card>{children}</Card>; }
    function Section() { return <section />; }
    function Redirect() { return redirect("/"); }
  `),
    [],
  );
});

test("pages and UI modules contain no trivial component forwarding", async () => {
  const files = [...listSourceFiles(appRoot), ...listSourceFiles(componentsRoot)].filter(
    (file) => path.basename(file) === "page.tsx" || isRouteColocatedView(file) || file.startsWith(componentsRoot),
  );
  const found = await Promise.all(files.map((file) => passThroughComponents(read(file))));
  const violations = files.flatMap((file, index) => found[index]!.map((name) => `${path.relative(root, file)}: ${name}`));
  assert.deepEqual(violations, []);
});

test("route actions use only the canonical _action.ts filename outside private UI", () => {
  const violations = listSourceFiles(appRoot).filter(
    (file) => /^_?actions?\.tsx?$/.test(path.basename(file)) && (path.basename(file) !== "_action.ts" || isRouteColocatedView(file)),
  );
  assert.deepEqual(
    violations.map((file) => path.relative(root, file)),
    [],
  );
});
