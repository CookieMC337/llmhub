"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "@/i18n/routing";
import { useErrorToast } from "@/components/console/use-error-toast";
import { notifyWorkspace, onWorkspaceChange, relayOtherTabs } from "@/lib/auth/workspace-event";
import { ActionDataScope } from "@/lib/hooks/use-action-data";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import type { ConsoleScopeState, ScopeKind } from "@/types/console";
import { loadConsoleScopeAction, setWorkspaceAction } from "../_action";
import { useConsoleUser } from "./console-user";
import { homePath, platformOnlyPath } from "./nav-data";
import { applyChange, replaceScope, scopeKey, startScope } from "./scope-state";

type ConsoleScopeValue = ConsoleScopeState & {
  access: string;
  kind: ScopeKind;
  shown: boolean;
  pending: boolean;
  revision: number;
  signal: AbortSignal | null;
  switchTo: (orgId: string | null) => void;
  refresh: () => void;
};

const PLATFORM_ONLY: ConsoleScopeValue = {
  access: "",
  scope: { kind: "platform" },
  companies: [],
  canSwitch: false,
  kind: "platform",
  shown: false,
  pending: false,
  revision: 0,
  signal: null,
  switchTo: () => {},
  refresh: () => {},
};

const ConsoleScopeContext = createContext<ConsoleScopeValue>(PLATFORM_ONLY);

export function useConsoleScope(): ConsoleScopeValue {
  return useContext(ConsoleScopeContext);
}

export function ScopedPage({ children }: { children: React.ReactNode }) {
  const { revision, signal } = useConsoleScope();
  return (
    <ActionDataScope.Provider key={revision} value={signal}>
      {children}
    </ActionDataScope.Provider>
  );
}

export default function ConsoleScopeProvider({
  access,
  initial,
  children,
}: {
  access: string;
  initial: ConsoleScopeState;
  children: React.ReactNode;
}) {
  const { permissions } = useConsoleUser();
  const router = useRouter();
  const pathname = usePathname();
  const showError = useErrorToast();
  const [workspace, setWorkspace] = useState(() => startScope(initial));
  const [pending, startSwitch] = useTransition();
  const current = useRef(workspace);
  const refreshTicket = useRef(0);
  const { state, revision, controller } = workspace;
  const kind = state.scope.kind;

  useEffect(() => {
    if (kind === "company" && platformOnlyPath(pathname)) router.replace(homePath(permissions, "company"));
  }, [kind, pathname, permissions, router]);

  const invalidateRefresh = useCallback(() => ++refreshTicket.current, []);
  const replace = useCallback(
    (next: ConsoleScopeState) => {
      const previous = current.current;
      if (previous.state === next) return;
      invalidateRefresh();
      current.current = replaceScope(previous, next);
      setWorkspace(current.current);
    },
    [invalidateRefresh],
  );

  useEffect(() => {
    const stop = onWorkspaceChange((change) => replace(applyChange(current.current.state, change)));
    const close = relayOtherTabs();
    return () => {
      invalidateRefresh();
      stop();
      close();
    };
  }, [invalidateRefresh, replace]);

  const switchTo = useCallback(
    (orgId: string | null) => {
      if (!current.current.state.canSwitch || orgId === scopeKey(current.current.state.scope)) return;
      invalidateRefresh();
      startSwitch(async () => {
        const result = await settleAction(() => setWorkspaceAction(orgId ?? ""));
        if (isActionFail(result)) {
          showError(result.error);
          return;
        }
        notifyWorkspace(result);
      });
    },
    [invalidateRefresh, showError],
  );

  const refresh = useCallback(() => {
    const ticket = invalidateRefresh();
    void settleAction(loadConsoleScopeAction).then((result) => {
      if (ticket !== refreshTicket.current || isActionFail(result)) return;
      const moved = scopeKey(result.scope) !== scopeKey(current.current.state.scope);
      replace(result);
      if (moved) {
        notifyWorkspace({
          orgId: scopeKey(result.scope),
          alias: result.scope.kind === "company" ? result.scope.alias : "",
        });
      }
    });
  }, [invalidateRefresh, replace]);

  const value = useMemo(
    () => ({
      ...state,
      access,
      kind,
      shown: state.scope.kind === "company" || (state.canSwitch && state.companies.length > 0),
      pending,
      revision,
      signal: controller.signal,
      switchTo,
      refresh,
    }),
    [state, access, kind, pending, revision, controller, switchTo, refresh],
  );

  return <ConsoleScopeContext.Provider value={value}>{children}</ConsoleScopeContext.Provider>;
}
