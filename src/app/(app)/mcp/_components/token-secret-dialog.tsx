"use client";

import { Fragment } from "react";
import { Button, Card, Modal, Separator, type useOverlayState } from "@heroui/react";
import { Blocks, KeyRound, LibraryBig, PlugZap, ShieldCheck, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import CopyButton from "@/components/console/copy-button";
import IconTile from "@/components/console/icon-tile";
import EndpointLine from "./endpoint-line";
import { useOrigin } from "@/lib/hooks/use-origin";
import type { McpIssuedToken, McpTokenView } from "@/types/mcp";
import { targetPath, type ConnectTarget } from "./connect-target";

export type ShownToken = McpIssuedToken & { rotated: boolean };

type TokenEndpoint = { id: string; title: string; target: ConnectTarget; icon: LucideIcon };

function tokenEndpoints(token: Pick<McpTokenView, "servers" | "knowledgeBases" | "systemPermissions">, systemTitle: string): TokenEndpoint[] {
  return [
    ...token.servers.map((server) => ({
      id: `server:${server.serverId}`,
      title: server.name,
      target: { kind: "server" as const, serverId: server.serverId },
      icon: Blocks,
    })),
    ...token.knowledgeBases.map((base) => ({
      id: `kb:${base.id}`,
      title: base.name || base.id,
      target: { kind: "kb" as const, storeId: base.id },
      icon: LibraryBig,
    })),
    ...(token.systemPermissions.length ? [{ id: "system", title: systemTitle, target: { kind: "system" as const }, icon: ShieldCheck }] : []),
  ];
}

export default function TokenSecretDialog({
  state,
  shown,
  onConnect,
}: {
  state: ReturnType<typeof useOverlayState>;
  shown: ShownToken | null;
  onConnect?: (target: ConnectTarget) => void;
}) {
  const t = useTranslations("Mcp.tokens.secret");
  const tBuiltIn = useTranslations("Mcp.builtIn");
  const tList = useTranslations("Mcp.list");
  const origin = useOrigin();
  const rotated = shown?.rotated ? "yes" : "no";
  const endpoints = shown ? tokenEndpoints(shown.token, tBuiltIn("name", { id: "system" })) : [];

  return (
    <Modal.Backdrop variant="blur" isDismissable={false} isOpen={state.isOpen} onOpenChange={state.setOpen}>
      <Modal.Container>
        <Modal.Dialog className="max-w-xl">
          {({ close }) => (
            <>
              <Modal.Header className="flex-row items-center gap-3">
                <IconTile icon={KeyRound} tone="success" />
                <div className="min-w-0 space-y-1">
                  <Modal.Heading className="break-words">{t("title", { name: shown?.token.name ?? "", rotated })}</Modal.Heading>
                  <p className="text-sm text-muted">{t("subtitle", { rotated })}</p>
                </div>
              </Modal.Header>
              <Modal.Body className="space-y-5">
                <Card variant="secondary">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-foreground">{t("tokenLabel")}</p>
                    <CopyButton text={shown?.secret ?? ""} label={t("copyToken")} variant="secondary" showLabel />
                  </div>
                  <code className="font-mono text-sm break-all text-foreground">{shown?.secret}</code>
                  <p className="text-xs text-warning">{t("onceHint")}</p>
                </Card>
                {endpoints.length ? (
                  <div className="space-y-2">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium text-foreground">{t("endpoints")}</p>
                      <p className="text-xs text-muted">{t(onConnect ? "endpointsHint" : "endpointsCopyHint")}</p>
                    </div>
                    <Card variant="secondary">
                      {endpoints.map((endpoint, index) => (
                        <Fragment key={endpoint.id}>
                          {index ? <Separator /> : null}
                          <div className="flex flex-wrap items-center gap-3">
                            <IconTile icon={endpoint.icon} tone="neutral" size="sm" />
                            <div className="min-w-0 flex-1 basis-48">
                              <p className="text-sm font-medium break-words text-foreground">{endpoint.title || t("removed")}</p>
                              <EndpointLine
                                url={`${origin}${targetPath(endpoint.target)}`}
                                copyLabel={t("copyUrl", { name: endpoint.title || t("removed") })}
                              />
                            </div>
                            {onConnect ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                aria-label={tList("connectLabel", { name: endpoint.title || t("removed") })}
                                onPress={() => {
                                  close();
                                  onConnect(endpoint.target);
                                }}
                              >
                                <PlugZap size={14} aria-hidden />
                                {t("setup")}
                              </Button>
                            ) : null}
                          </div>
                        </Fragment>
                      ))}
                    </Card>
                  </div>
                ) : null}
              </Modal.Body>
              <Modal.Footer>
                <Button onPress={close}>{t("done")}</Button>
              </Modal.Footer>
            </>
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
