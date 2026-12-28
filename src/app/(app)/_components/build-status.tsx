"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@heroui/react";
import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { watchAccess } from "@/lib/auth/access-watch";
import { isActionFail } from "@/lib/http/action-result";
import { checkDue, reloadRequired, UPDATE_RECHECK_MS, VERSION_POLL_MS } from "@/lib/updates/build-change";
import { finishedRunChime, requestUpdateChime } from "@/lib/updates/update-chime";
import type { BuildInfo, UpdateStatus } from "@/types/updates";
import { loadConsoleAccessAction, loadUpdateStatusAction } from "../_action";
import { useConsoleScope } from "./console-scope";
import { useBuildConnection } from "./use-build-connection";

type BuildStatus = ReturnType<typeof useBuildConnection> & {
  loaded: string;
  served: BuildInfo | null;
  update: UpdateStatus | null;
};

const BuildStatusContext = createContext<BuildStatus | null>(null);

export function useBuildStatus() {
  return useContext(BuildStatusContext);
}

export function reloadPage() {
  window.location.reload();
}

export default function BuildStatusProvider({
  version,
  canReadUpdates,
  children,
}: {
  version: string;
  canReadUpdates: boolean;
  children: React.ReactNode;
}) {
  const t = useTranslations("Common");
  const { access } = useConsoleScope();
  const [served, setServed] = useState<BuildInfo | null>(null);
  const [update, setUpdate] = useState<UpdateStatus | null>(null);
  const updateCheckedAt = useRef<number | null>(null);
  const announced = useRef<string | null>(null);
  const seenResultAt = useRef<string | null | undefined>(undefined);

  const announce = useCallback(
    (info: BuildInfo) => {
      setServed(info);
      if (!reloadRequired(version, info.version) || announced.current === info.version) return;
      announced.current = info.version;
      toast(t("version.installed"), {
        description: t("version.reloadHint"),
        variant: "accent",
        timeout: 0,
        indicator: <RotateCw size={16} aria-hidden />,
        actionProps: { children: t("version.reload"), onPress: reloadPage },
      });
    },
    [t, version],
  );

  const { health, checking, check, live, liveConnected, setUpdater } = useBuildConnection(announce);
  const loadUpdate = useCallback(() => {
    updateCheckedAt.current = Date.now();
    loadUpdateStatusAction().then((result) => {
      if (!isActionFail(result)) setUpdate(result);
    }, check);
  }, [check]);

  useEffect(() => watchAccess({ key: access, check: loadConsoleAccessAction, reload: reloadPage }), [access]);

  const updater = live?.updater ?? null;
  const lastResult = updater?.lastResult ?? null;

  useEffect(() => {
    if (!updater) return;
    const tone = finishedRunChime(seenResultAt.current, lastResult, Date.now());
    seenResultAt.current = lastResult?.at ?? null;
    if (tone && lastResult) requestUpdateChime(`${lastResult.commandId ?? "auto"}:${lastResult.at}`, tone);
  }, [updater, lastResult]);

  useEffect(() => {
    if (!canReadUpdates) return;
    function tick() {
      if (document.visibilityState === "hidden") return;
      if (checkDue(updateCheckedAt.current, Date.now(), UPDATE_RECHECK_MS)) loadUpdate();
    }
    tick();
    const timer = setInterval(tick, VERSION_POLL_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [canReadUpdates, loadUpdate]);

  const value = useMemo(
    () => ({
      loaded: version,
      served,
      health,
      checking,
      check,
      update: canReadUpdates ? update : null,
      live,
      liveConnected,
      setUpdater,
    }),
    [version, served, health, checking, check, canReadUpdates, update, live, liveConnected, setUpdater],
  );
  return <BuildStatusContext.Provider value={value}>{children}</BuildStatusContext.Provider>;
}
