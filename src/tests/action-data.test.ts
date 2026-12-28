import assert from "node:assert/strict";
import { onTestFinished, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applyChange, replaceScope, startScope } from "@/app/(app)/_components/scope-state";
import { createActionData } from "@/lib/hooks/action-data";
import { useActionData } from "@/lib/hooks/use-action-data";
import { actionFail, onActionFail } from "@/lib/http/action-result";
import type { ActionResult } from "@/types/actions";
import type { ConsoleScopeState } from "@/types/console";

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

test("the server renders the initial result without triggering actions or access checks", async () => {
  const calls: string[] = [];
  onTestFinished(onActionFail((code) => calls.push(code)));
  function Read({ initialResult }: { initialResult?: ActionResult<number> }) {
    const { data, error, pending } = useActionData(
      async () => {
        calls.push("load");
        return 23;
      },
      (value) => calls.push(String(value)),
      { initialResult },
    );
    return createElement("output", null, pending ? "pending" : (error ?? data));
  }

  assert.equal(renderToStaticMarkup(createElement(Read, { initialResult: 0 })), "<output>0</output>");
  assert.equal(renderToStaticMarkup(createElement(Read, { initialResult: actionFail("FORBIDDEN") })), "<output>FORBIDDEN</output>");
  assert.equal(renderToStaticMarkup(createElement(Read)), "<output>pending</output>");
  await turn();
  assert.deepEqual(calls, []);
});

test("strict effect replay hydrates once and refreshing keeps the server value while a single read runs", async () => {
  const result = Promise.withResolvers<number>();
  let reads = 0;
  const store = createActionData(() => {
    reads++;
    return result.promise;
  }, 0);
  const loaded: number[] = [];
  const subscribe = () =>
    store.subscribe(
      () => {},
      (value) => loaded.push(value),
    );
  subscribe()();
  const unsubscribe = subscribe();
  await turn();
  assert.deepEqual(loaded, [0]);
  assert.equal(reads, 0);
  store.reload();
  store.reload();
  await turn();
  store.reload();
  assert.deepEqual(store.read(), { data: 0, pending: true, error: null });
  result.resolve(7);
  await turn();
  assert.equal(reads, 1);
  assert.deepEqual(loaded, [0, 7]);
  assert.deepEqual(store.read(), { data: 7, pending: false, error: null });
  unsubscribe();
});

test("an unseeded mount performs one read across effect replay and ignores resolution after unmount", async () => {
  const result = Promise.withResolvers<number>();
  let reads = 0;
  const store = createActionData(() => {
    reads++;
    return result.promise;
  });
  const updates: number[] = [];
  const subscribe = () =>
    store.subscribe(
      () => updates.push(0),
      (value) => updates.push(value),
    );
  subscribe()();
  const unsubscribe = subscribe();
  await turn();
  assert.equal(reads, 1);
  unsubscribe();
  result.resolve(1);
  store.reloadWith(async () => ++reads);
  await turn();
  assert.equal(reads, 1);
  assert.deepEqual(updates, []);
});

test("only the latest query may publish, call onLoad or signal an access check", async () => {
  const older = Promise.withResolvers<ActionResult<number>>();
  const store = createActionData<number>(() => older.promise);
  const events: (string | number)[] = [];
  onTestFinished(onActionFail((code) => events.push(code)));
  onTestFinished(
    store.subscribe(
      () => {},
      (value) => events.push(value),
    ),
  );
  await turn();
  store.reloadWith(async () => {
    events.push("superseded");
    return 2;
  });
  store.reloadWith(async () => 3);
  await turn();
  older.resolve(actionFail("FORBIDDEN"));
  await turn();
  assert.deepEqual(events, [3]);
  assert.deepEqual(store.read(), { data: 3, pending: false, error: null });
});

test("a failed refresh preserves data only for transient failures of the same query", async () => {
  let response: ActionResult<number> = actionFail("REQUEST_FAILED");
  const store = createActionData<number>(async () => response, 4);
  const failures: string[] = [];
  onTestFinished(onActionFail((code) => failures.push(code)));
  onTestFinished(
    store.subscribe(
      () => {},
      () => {},
    ),
  );
  store.reload();
  await turn();
  assert.deepEqual(store.read(), { data: 4, pending: false, error: "REQUEST_FAILED" });
  response = actionFail("FORBIDDEN");
  store.reload();
  await turn();
  assert.deepEqual(store.read(), { data: null, pending: false, error: "FORBIDDEN" });
  assert.deepEqual(failures, ["REQUEST_FAILED", "FORBIDDEN"]);
  store.setData(5);
  assert.equal(store.read().data, null);
  response = 6;
  store.reload();
  await turn();
  assert.equal(store.read().data, 6);
  store.reloadWith(async () => {
    throw new Error("Offline");
  });
  await turn();
  assert.deepEqual(store.read(), { data: null, pending: false, error: "REQUEST_FAILED" });
});

test("an initial denial is reported once after mount and waits for an explicit retry", async () => {
  let reads = 0;
  const failures: string[] = [];
  onTestFinished(onActionFail((code) => failures.push(code)));
  const store = createActionData<number>(async () => ++reads, actionFail("Unauthorized"));
  assert.deepEqual(failures, []);
  const subscribe = () =>
    store.subscribe(
      () => {},
      () => {},
    );
  subscribe()();
  onTestFinished(subscribe());
  await turn();
  assert.equal(reads, 0);
  assert.deepEqual(failures, ["Unauthorized"]);
  store.reload();
  await turn();
  assert.deepEqual(store.read(), { data: 1, pending: false, error: null });
});

test("a completed mutation wins over an older refresh but cannot override a different query", async () => {
  const older = Promise.withResolvers<number>();
  const store = createActionData(() => older.promise, 1);
  const loaded: number[] = [];
  onTestFinished(
    store.subscribe(
      () => {},
      (value) => loaded.push(value),
    ),
  );
  await turn();
  store.reload();
  await turn();
  store.setData((current) => current + 1);
  older.resolve(1);
  await turn();
  assert.deepEqual(store.read(), { data: 2, pending: false, error: null });
  assert.deepEqual(loaded, [1]);
  store.reloadWith(async () => 3);
  store.setData(99);
  await turn();
  assert.deepEqual(store.read(), { data: 3, pending: false, error: null });
  assert.deepEqual(loaded, [1, 3]);
});

test("standalone invalidation clears data immediately and starts only the latest default read", async () => {
  let defaults = 0;
  const store = createActionData(async () => ++defaults, 0);
  onTestFinished(
    store.subscribe(
      () => {},
      () => {},
    ),
  );
  store.reloadWith(async () => 4);
  await turn();
  assert.equal(store.read().data, 4);
  store.reset();
  store.reset();
  assert.deepEqual(store.read(), { data: null, pending: true, error: null });
  await turn();
  assert.deepEqual(store.read(), { data: 1, pending: false, error: null });
  assert.equal(defaults, 1);
});

test("a workspace switch invalidates all outstanding reads before cleanup and never revives a prior scope", async () => {
  const company = { id: "orgacme0001", alias: "Acme" };
  const initial: ConsoleScopeState = { scope: { kind: "platform" }, companies: [company], canSwitch: true };
  const platform = startScope(initial);
  const older = Promise.withResolvers<number>();
  let reads = 0;
  const store = createActionData(
    () => {
      reads++;
      return older.promise;
    },
    1,
    platform.controller.signal,
  );
  const loaded: number[] = [];
  onTestFinished(
    store.subscribe(
      () => {},
      (value) => loaded.push(value),
    ),
  );
  await turn();
  store.reload();
  await turn();
  const selected = applyChange(initial, { orgId: company.id, alias: company.alias });
  const next = replaceScope(platform, selected);
  assert.equal(platform.controller.signal.aborted, true);
  assert.equal(next.controller.signal.aborted, false);
  assert.equal(next.revision, 1);
  store.reloadWith(async () => ++reads);
  older.resolve(8);
  await turn();
  assert.equal(reads, 1);
  assert.deepEqual(loaded, [1]);
  const renamed = replaceScope(next, applyChange(selected, { orgId: company.id, alias: "Acme 2" }));
  assert.equal(renamed.controller, next.controller);
  assert.equal(renamed.revision, 1);
  const restored = replaceScope(renamed, initial);
  assert.equal(restored.revision, 2);
  assert.notEqual(restored.controller, platform.controller);
  assert.equal(next.controller.signal.aborted, true);
  const locked = { ...selected, canSwitch: false };
  assert.equal(applyChange(locked, { orgId: null, alias: "" }), locked);
});
