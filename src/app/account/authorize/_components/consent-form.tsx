"use client";

import { useState, useTransition } from "react";
import {
  Alert,
  Avatar,
  Button,
  buttonVariants,
  Card,
  Checkbox,
  Chip,
  Description,
  Label,
  ListBox,
  Select,
  Separator,
  Spinner,
} from "@heroui/react";
import { ArrowUpRight, LibraryBig, Plug, RefreshCw, Server, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { useErrorToast } from "@/components/console/use-error-toast";
import SystemPermissionsField from "@/components/mcp/system-permissions-field";
import { Link } from "@/i18n/routing";
import { isActionFail } from "@/lib/http/action-result";
import { levelRank } from "@/lib/mcp/resolve";
import type { Permission } from "@/types/auth";
import type { McpEndpointScope, McpGrantLevel, McpInstanceReadiness, McpReadiness } from "@/types/mcp";
import type { OAuthConsentAccess, OAuthConsentView, OAuthLifetime, OAuthServerOption } from "@/types/oauth";
import { approveConsentAction, denyConsentAction, loadConsentServersAction } from "../_action";

const GRANT_LEVELS = ["read", "write", "all"] as const satisfies readonly McpGrantLevel[];

function levelsOf(server: OAuthServerOption): McpGrantLevel[] {
  return GRANT_LEVELS.filter((level) => levelRank(level) <= levelRank(server.maxAccess) && levelRank(level) >= levelRank(server.usefulFrom));
}

function initialLevel(server: OAuthServerOption | null): McpGrantLevel | null {
  return server ? (levelsOf(server)[0] ?? null) : null;
}

function endpointKind(endpoint: McpEndpointScope): "server" | "kb" | "kbOne" | "system" {
  return endpoint.kind === "kb" && endpoint.storeId ? "kbOne" : endpoint.kind;
}

const ENDPOINT_ICONS = {
  server: Server,
  kb: LibraryBig,
  kbOne: LibraryBig,
  system: ShieldCheck,
} as const;

function ReadinessNotice({ readiness, checking, onRecheck }: { readiness: McpReadiness; checking: boolean; onRecheck: () => void }) {
  const t = useTranslations("OAuth.consent");
  const server = readiness.server?.name ?? "";
  const action = readiness.nextAction;
  return (
    <Alert status={readiness.state === "not_available" ? "danger" : "warning"}>
      <Alert.Indicator />
      <Alert.Content className="min-w-0 gap-3">
        <div>
          <Alert.Title>{t("readinessTitle", { state: readiness.state, server })}</Alert.Title>
          <Alert.Description>{t("readinessBody", { state: readiness.state, server, action: action.kind })}</Alert.Description>
        </div>
        <div className="flex flex-wrap gap-2">
          {action.kind === "connect_personal" ? (
            <Link href="/mcp?tab=access" target="_blank" rel="noopener" className={buttonVariants({ size: "sm" })}>
              {t("connectPersonal", { auth: readiness.server?.signIn ?? "static", server })}
              <ArrowUpRight size={14} aria-hidden />
            </Link>
          ) : null}
          <Button size="sm" variant="secondary" onPress={onRecheck} isPending={checking}>
            {({ isPending }) => (
              <>
                {isPending ? <Spinner size="sm" color="current" /> : <RefreshCw size={14} aria-hidden />}
                {t("recheck")}
              </>
            )}
          </Button>
        </div>
      </Alert.Content>
    </Alert>
  );
}

function ConsentInstances({ instances, pinned }: { instances: McpInstanceReadiness[]; pinned: boolean }) {
  const t = useTranslations("OAuth.consent");
  return (
    <section className="space-y-2 text-left" aria-labelledby="consent-instances">
      <div className="space-y-0.5">
        <h2 id="consent-instances" className="text-sm font-medium text-foreground">
          {t("instances.title", { count: instances.length })}
        </h2>
        <p className="text-sm text-muted">{t("instances.hint", { mode: pinned ? "pinned" : instances.length > 1 ? "choose" : "one" })}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {instances.map((instance) => (
          <li key={instance.slug}>
            <Card variant="secondary">
              <Card.Content className="w-full items-start gap-2">
                <div className="w-full min-w-0">
                  <p className="text-sm font-medium break-words text-foreground">{instance.name}</p>
                  <p className="font-mono text-xs break-all text-muted">{instance.slug}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Chip size="sm" variant="soft">
                    {t("instances.scope", { scope: instance.scope })}
                  </Chip>
                  <Chip size="sm" variant="soft" color={instance.state === "ready" ? "success" : "warning"}>
                    {t("instances.state", { state: instance.state })}
                  </Chip>
                </div>
              </Card.Content>
            </Card>
          </li>
        ))}
      </ul>
    </section>
  );
}

function PermissionSelect({
  server,
  level,
  onChange,
  isDisabled,
}: {
  server: OAuthServerOption;
  level: McpGrantLevel;
  onChange: (level: McpGrantLevel) => void;
  isDisabled: boolean;
}) {
  const t = useTranslations("OAuth.consent");
  const tAccess = useTranslations("Mcp.access");
  const levels = levelsOf(server);
  return (
    <Select
      fullWidth
      selectedKey={level}
      onSelectionChange={(key) => {
        const next = levels.find((option) => option === String(key));
        if (next) onChange(next);
      }}
      isDisabled={isDisabled}
    >
      <Label>{t("permission")}</Label>
      <Select.Trigger>
        <Select.Value />
        <Select.Indicator />
      </Select.Trigger>
      <Select.Popover>
        <ListBox aria-label={t("permission")}>
          {levels.map((option) => (
            <ListBox.Item key={option} id={option} textValue={tAccess("level", { access: option })}>
              <div className="flex min-w-0 flex-col">
                <Label>{tAccess("level", { access: option })}</Label>
                <Description>{t("levelTools", { count: server.toolsAt[option] })}</Description>
              </div>
              <ListBox.ItemIndicator />
            </ListBox.Item>
          ))}
        </ListBox>
      </Select.Popover>
      <Description>
        {t("permissionHint", {
          count: server.toolsAt[level],
          total: server.toolCount,
          ceiling: tAccess("level", { access: server.maxAccess }),
        })}
      </Description>
    </Select>
  );
}

export default function ConsentForm({ view }: { view: OAuthConsentView }) {
  const t = useTranslations("OAuth.consent");
  const showError = useErrorToast();
  const [access, setAccess] = useState<OAuthConsentAccess>(view.access);
  const [level, setLevel] = useState<McpGrantLevel | null>(() => initialLevel(view.access.server));
  const [bases, setBases] = useState<string[]>(() => view.access.knowledgeBases.map((base) => base.id));
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [lifetime, setLifetime] = useState<OAuthLifetime>(view.defaultLifetime);
  const [leaving, setLeaving] = useState(false);
  const [approving, startApprove] = useTransition();
  const [denying, startDeny] = useTransition();
  const [checking, startCheck] = useTransition();
  const pending = approving || denying || leaving;

  const endpoint = endpointKind(view.endpoint);
  const knowledgeEndpoint = endpoint === "kb" || endpoint === "kbOne";
  const server = access.server;
  const readiness = endpoint === "server" ? access.readiness : null;
  const pickedBases = bases.filter((id) => access.knowledgeBases.some((base) => base.id === id));
  const endpointName =
    endpoint === "kbOne" ? (access.knowledgeBases[0]?.name ?? "") : endpoint === "server" ? (server?.name ?? readiness?.server?.name ?? "") : "";
  const endpointDescription =
    endpoint === "kbOne"
      ? (access.knowledgeBases[0]?.description ?? "")
      : endpoint === "server"
        ? (server?.description ?? readiness?.server?.description ?? "")
        : "";
  const grants = endpoint === "system" ? permissions.length : knowledgeEndpoint ? pickedBases.length : server && level ? 1 : 0;
  const client = view.client.name || t("unnamed");
  const kind = view.client.redirectScheme === "https" ? "web" : view.client.loopback ? "loopback" : "app";

  function leave(redirect: string) {
    setLeaving(true);
    window.location.assign(redirect);
  }

  function recheck() {
    startCheck(async () => {
      const result = await loadConsentServersAction({ requestId: view.requestId });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      setAccess(result);
      setLevel((current) => {
        const options = result.server ? levelsOf(result.server) : [];
        return current && options.includes(current) ? current : (options[0] ?? null);
      });
    });
  }

  function approve() {
    startApprove(async () => {
      const result = await approveConsentAction({
        requestId: view.requestId,
        servers: endpoint === "server" && server && level ? [{ id: server.id, access: level }] : [],
        knowledgeBases: knowledgeEndpoint ? pickedBases : [],
        systemPermissions: endpoint === "system" ? permissions : [],
        lifetimeDays: lifetime,
      });
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      leave(result.redirect);
    });
  }

  function deny() {
    startDeny(async () => {
      const result = await denyConsentAction(view.requestId);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      leave(result.redirect);
    });
  }

  if (leaving) {
    return (
      <Alert status="accent">
        <Alert.Indicator>
          <Spinner size="sm" color="current" />
        </Alert.Indicator>
        <Alert.Content>
          <Alert.Title>{t("returning")}</Alert.Title>
          <Alert.Description>{t("returningHint")}</Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }

  const endpointIcon = ENDPOINT_ICONS[endpoint];

  return (
    <div className="space-y-5">
      <Card variant="secondary">
        <Card.Content className="space-y-3">
          <div className="flex items-start gap-3">
            {view.client.logo ? (
              <Avatar size="md">
                <Avatar.Image src={view.client.logo} alt="" />
                <Avatar.Fallback>
                  <Plug size={16} aria-hidden />
                </Avatar.Fallback>
              </Avatar>
            ) : (
              <IconTile icon={Plug} size="lg" tone={view.client.verified ? "accent" : "warning"} />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-medium break-words text-foreground">{client}</p>
                <Chip size="sm" variant="soft" color={view.client.verified ? "success" : "warning"}>
                  {view.client.verified ? t("verified") : t("unverified")}
                </Chip>
              </div>
              <p className="text-sm break-words text-muted">
                {view.client.verified
                  ? t("verifiedHint", { host: new URL(view.client.clientId).host })
                  : t("unverifiedHint", { loopback: view.client.loopback ? "yes" : "no" })}
              </p>
              <p className="text-sm break-words text-muted">
                {t("returnsTo", { kind, host: view.client.redirectHost, scheme: view.client.redirectScheme })}
              </p>
            </div>
          </div>
        </Card.Content>
      </Card>

      {view.client.loopback ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t("loopbackWarning", { host: view.client.redirectHost })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}

      <p className="text-sm break-words text-muted">{t("signedInAs", { name: view.account.name, email: view.account.email })}</p>

      {!view.canIssue ? (
        <Alert status="danger">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t("noPermission")}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <IconTile icon={endpointIcon} size="sm" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-sm font-medium break-words text-foreground">
                {t("endpoint", { kind: endpoint, server: endpointName, named: endpointName ? "yes" : "no" })}
              </p>
              {endpointDescription ? <p className="text-sm break-words text-muted">{endpointDescription}</p> : null}
              <p className="text-sm text-muted">{t("endpointHint", { kind: endpoint })}</p>
            </div>
          </div>

          {endpoint === "system" ? (
            <div className="space-y-3">
              <p className="text-sm text-muted">{t("systemHint")}</p>
              <SystemPermissionsField choices={view.systemChoices} value={permissions} onChange={setPermissions} isDisabled={pending} />
            </div>
          ) : knowledgeEndpoint ? (
            access.knowledgeBases.length === 0 ? (
              <Alert status="warning">
                <Alert.Indicator />
                <Alert.Content>
                  <Alert.Description>{access.locked ? t("noKnowledgeBase") : t("noKnowledgeBases")}</Alert.Description>
                </Alert.Content>
              </Alert>
            ) : access.locked ? null : (
              <fieldset className="space-y-3">
                <legend className="mb-2 text-sm font-medium text-foreground">{t("knowledgeBases")}</legend>
                {access.knowledgeBases.map((base) => (
                  <Card key={base.id} variant="secondary">
                    <Card.Content>
                      <Checkbox
                        isSelected={bases.includes(base.id)}
                        onChange={(on) =>
                          setBases((current) =>
                            on ? [...current.filter((id) => id !== base.id), base.id] : current.filter((id) => id !== base.id),
                          )
                        }
                        isDisabled={pending}
                      >
                        <Checkbox.Content>
                          <Checkbox.Control>
                            <Checkbox.Indicator />
                          </Checkbox.Control>
                          <Label className="break-words">{base.name || base.id}</Label>
                        </Checkbox.Content>
                        {base.description ? <Description>{base.description}</Description> : null}
                      </Checkbox>
                    </Card.Content>
                  </Card>
                ))}
              </fieldset>
            )
          ) : (
            <>
              {readiness && readiness.state !== "ready" ? (
                <ReadinessNotice readiness={readiness} checking={checking} onRecheck={recheck} />
              ) : null}
              {server && level ? <PermissionSelect server={server} level={level} onChange={setLevel} isDisabled={pending} /> : null}
              {readiness?.instances?.length ? (
                <ConsentInstances instances={readiness.instances} pinned={view.endpoint.kind === "server" && Boolean(view.endpoint.instance)} />
              ) : null}
            </>
          )}

          <Select
            fullWidth
            selectedKey={String(lifetime)}
            onSelectionChange={(key) => {
              const next = view.lifetimes.find((days) => String(days) === String(key));
              if (next) setLifetime(next);
            }}
            isDisabled={pending}
          >
            <Label>{t("lifetime")}</Label>
            <Select.Trigger>
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox aria-label={t("lifetime")}>
                {view.lifetimes.map((days) => (
                  <ListBox.Item key={days} id={String(days)} textValue={t("lifetimeOption", { days })}>
                    {t("lifetimeOption", { days })}
                    <ListBox.ItemIndicator />
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
            <Description>{t("lifetimeHint")}</Description>
          </Select>
        </>
      )}

      <Separator />
      <div className={view.canIssue ? "flex flex-col-reverse gap-3 sm:grid sm:grid-cols-2" : "flex flex-col"}>
        <Button fullWidth variant="secondary" onPress={deny} isPending={denying} isDisabled={pending}>
          {({ isPending }) => (
            <>
              {isPending ? <Spinner size="sm" color="current" /> : null}
              {t("deny")}
            </>
          )}
        </Button>
        {view.canIssue ? (
          <Button fullWidth onPress={approve} isPending={approving} isDisabled={pending || checking || grants === 0}>
            {({ isPending }) => (
              <>
                {isPending ? <Spinner size="sm" color="current" /> : null}
                {t("allow")}
              </>
            )}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
