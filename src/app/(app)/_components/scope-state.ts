import type { ConsoleScope, ConsoleScopeState, WorkspaceChange } from "@/types/console";

export function scopeKey(scope: ConsoleScope): string | null {
  return scope.kind === "company" ? scope.id : null;
}

export function startScope(state: ConsoleScopeState, revision = 0) {
  return { state, revision, controller: new AbortController() };
}

export function replaceScope(previous: ReturnType<typeof startScope>, state: ConsoleScopeState) {
  if (scopeKey(previous.state.scope) === scopeKey(state.scope)) return { ...previous, state };
  previous.controller.abort();
  return startScope(state, previous.revision + 1);
}

export function applyChange(state: ConsoleScopeState, change: WorkspaceChange): ConsoleScopeState {
  if (!state.canSwitch) return state;
  if (!change.orgId) return state.scope.kind === "platform" ? state : { ...state, scope: { kind: "platform" } };
  const known = state.companies.find((company) => company.id === change.orgId);
  const company = { id: change.orgId, alias: change.alias || known?.alias || "" };
  if (state.scope.kind === "company" && state.scope.id === company.id && state.scope.alias === company.alias) return state;
  const companies =
    known?.alias === company.alias
      ? state.companies
      : [...state.companies.filter((row) => row.id !== company.id), company].sort((a, b) => a.alias.localeCompare(b.alias));
  return { ...state, scope: { kind: "company", ...company }, companies };
}
