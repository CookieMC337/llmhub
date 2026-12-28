import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { onWorkspaceChange } from "@/lib/auth/workspace-event";
import type { ActionData, ActionDataOptions, ActionLoader } from "@/types/actions";
import { createActionData } from "./action-data";

export const ActionDataScope = createContext<AbortSignal | null>(null);

export function useActionData<T>(load: ActionLoader<T>, onLoad?: (data: T) => void, options?: ActionDataOptions<T>): ActionData<T> {
  const scope = useContext(ActionDataScope);
  const [store] = useState(() => createActionData(load, options?.initialResult, scope));
  const listener = useRef(onLoad);
  useEffect(() => {
    listener.current = onLoad;
  }, [onLoad]);

  const subscribe = useCallback(
    (onChange: () => void) => {
      const unsubscribe = store.subscribe(onChange, (data) => listener.current?.(data));
      const stop = scope ? null : onWorkspaceChange(store.reset);
      return () => {
        stop?.();
        unsubscribe();
      };
    },
    [store, scope],
  );
  const snapshot = useSyncExternalStore(subscribe, store.read, store.read);
  return { ...snapshot, reload: store.reload, reloadWith: store.reloadWith, setData: store.setData };
}
