import { deniedCode } from "@/lib/auth/access-watch";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import type { ActionDataUpdate, ActionLoader, ActionResult, ActionSnapshot } from "@/types/actions";

function initialSnapshot<T>(result: ActionResult<T> | undefined): ActionSnapshot<T> {
  if (result === undefined) return { data: null, error: null, pending: true };
  if (isActionFail(result, { notify: false })) return { data: null, error: result.error, pending: false };
  return { data: result, error: null, pending: false };
}

function applyUpdate<T>(update: ActionDataUpdate<T>, current: T): T {
  return typeof update === "function" ? (update as (current: T) => T)(current) : update;
}

export function createActionData<T>(load: ActionLoader<T>, initialResult?: ActionResult<T>, scope?: AbortSignal | null) {
  let snapshot = initialSnapshot(initialResult);
  let loader = load;
  let revision = 0;
  let changingQuery = false;
  let subscriber: { changed: () => void; loaded: (data: T) => void } | null = null;

  function active(ticket = revision) {
    return subscriber !== null && !scope?.aborted && ticket === revision;
  }

  function publish(next: ActionSnapshot<T>) {
    snapshot = next;
    subscriber?.changed();
  }

  async function run(ticket: number) {
    if (!active(ticket)) return;
    const result = await settleAction(loader);
    if (!active(ticket)) return;
    const previous = changingQuery ? null : snapshot.data;
    changingQuery = false;
    if (isActionFail(result)) {
      publish({ data: deniedCode(result.error) ? null : previous, error: result.error, pending: false });
      return;
    }
    publish({ data: result, error: null, pending: false });
    subscriber?.loaded(result);
  }

  function subscribe(changed: () => void, loaded: (data: T) => void) {
    subscriber = { changed, loaded };
    const ticket = ++revision;
    queueMicrotask(() => {
      if (!active(ticket)) return;
      if (snapshot.pending) void run(ticket);
      else if (initialResult !== undefined && !isActionFail(initialResult)) loaded(initialResult);
      initialResult = undefined;
    });
    return () => {
      subscriber = null;
      revision++;
    };
  }

  function request() {
    initialResult = undefined;
    const ticket = ++revision;
    if (!snapshot.pending) publish({ ...snapshot, pending: true });
    queueMicrotask(() => void run(ticket));
  }

  function reload() {
    if (!active() || snapshot.pending) return;
    request();
  }

  function reloadWith(next: ActionLoader<T>) {
    if (!active()) return;
    loader = next;
    changingQuery = true;
    request();
  }

  function reset() {
    if (!active()) return;
    loader = load;
    changingQuery = false;
    publish({ data: null, error: null, pending: true });
    request();
  }

  function setData(update: ActionDataUpdate<T>) {
    if (!active() || changingQuery || snapshot.data === null) return;
    const data = applyUpdate(update, snapshot.data);
    if (Object.is(data, snapshot.data)) return;
    initialResult = undefined;
    revision++;
    publish({ data, error: null, pending: false });
  }

  return { subscribe, read: () => snapshot, reset, reload, reloadWith, setData };
}
