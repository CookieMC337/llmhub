"use client";

import type { ReactNode } from "react";
import { Alert, Button, Card, Chip, Drawer, Dropdown, Label, Separator, type useOverlayState } from "@heroui/react";
import { Braces, ChevronDown, Download, FileCode, FileText, Route, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import CopyButton from "@/components/console/copy-button";
import { SectionLoading } from "@/components/console/page-status";
import { useGuardrailHitLabel } from "@/components/guardrails/guardrail-hit";
import { Link } from "@/i18n/routing";
import type { RequestLogDetail, RequestLogExportFormat } from "@/types/logs";
import GuardrailChip from "./guardrail-chip";
import LabelChips from "./label-chips";
import LogContent from "./log-content";
import LogReplay from "./log-replay";
import PiiChip from "./pii-chip";
import PiiRestore from "./pii-restore";
import { shortId } from "./session-cells";
import StatusChip from "./status-chip";
import { PiiText } from "./transcript-content";

const EXPORT_FORMATS: { id: RequestLogExportFormat; icon: LucideIcon }[] = [
  { id: "pdf", icon: FileText },
  { id: "md", icon: FileCode },
  { id: "json", icon: Braces },
];

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? "min-w-0 sm:col-span-2" : "min-w-0"}>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

export default function LogDetailDialog({
  state,
  detail,
  onExport,
  onOpenSession,
}: {
  state: ReturnType<typeof useOverlayState>;
  detail: RequestLogDetail | null;
  onExport: (format: RequestLogExportFormat) => void;
  onOpenSession?: (detail: RequestLogDetail) => void;
}) {
  const t = useTranslations("Logs");
  const tDetail = useTranslations("Logs.detail");
  const tPii = useTranslations("Guardrails");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const hitLabel = useGuardrailHitLabel();
  const entities = (ids: string[]) =>
    ids.length
      ? format.list(
          ids.map((id) => tPii("entityLabel", { id })),
          "enumeration",
        )
      : tCommon("none");
  const hits = (list: string[]) => (list.length ? format.list(list.map(hitLabel), "enumeration") : tCommon("none"));
  const label = (kind: "key" | "user" | "member" | "org" | "team" | "project", name: string, id: string) =>
    name || (id ? t("deleted", { kind }) : tCommon("none"));

  const facts = (current: RequestLogDetail) => [
    { id: "cost", label: t("columns.cost"), value: format.number(current.cost, "price") },
    {
      id: "tokens",
      label: t("columns.tokens"),
      value: t("tokenFlow", { prompt: current.promptTokens, completion: current.completionTokens }),
    },
    { id: "latency", label: t("columns.latency"), value: t("latencyMs", { value: current.latencyMs }) },
    {
      id: "cache",
      label: tDetail("cache"),
      value: tDetail("cacheValue", { read: current.cacheReadTokens, written: current.cacheWriteTokens }),
    },
  ];

  return (
    <Drawer.Backdrop variant="blur" isOpen={state.isOpen} onOpenChange={state.setOpen}>
      <Drawer.Content placement="right">
        <Drawer.Dialog className="w-full sm:w-2xl xl:w-3xl">
          <Drawer.CloseTrigger aria-label={tCommon("close")} />
          <Drawer.Header className="space-y-3 pr-10">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <Drawer.Heading className="break-words">{detail ? detail.model : tDetail("title")}</Drawer.Heading>
                {detail ? <p className="text-sm text-muted">{format.dateTime(new Date(detail.createdAt), "zoned")}</p> : null}
              </div>
              {detail ? (
                <Dropdown>
                  <Button size="sm" variant="secondary">
                    <Download size={14} aria-hidden />
                    {tDetail("export")}
                    <ChevronDown size={14} aria-hidden />
                  </Button>
                  <Dropdown.Popover placement="bottom end">
                    <Dropdown.Menu
                      aria-label={tDetail("export")}
                      onAction={(key) => {
                        const picked = EXPORT_FORMATS.find((item) => item.id === key);
                        if (picked) onExport(picked.id);
                      }}
                    >
                      {EXPORT_FORMATS.map(({ id, icon: Icon }) => (
                        <Dropdown.Item key={id} id={id} textValue={tDetail("exportFormat", { format: id })}>
                          <Icon size={14} aria-hidden />
                          <Label>{tDetail("exportFormat", { format: id })}</Label>
                        </Dropdown.Item>
                      ))}
                    </Dropdown.Menu>
                  </Dropdown.Popover>
                </Dropdown>
              ) : null}
            </div>
            {detail ? (
              <div className="flex flex-wrap items-center gap-1">
                <StatusChip status={detail.status} outcome={detail.outcome} />
                {detail.stream ? (
                  <Chip size="sm" variant="soft" className="whitespace-nowrap">
                    {tDetail("streamed")}
                  </Chip>
                ) : null}
                {detail.agent ? (
                  <Chip size="sm" variant="soft" className="whitespace-nowrap">
                    {t("agent", { agent: detail.agent })}
                  </Chip>
                ) : null}
              </div>
            ) : null}
          </Drawer.Header>
          <Drawer.Body className="space-y-6">
            {!detail ? (
              <SectionLoading shape="details" />
            ) : (
              <>
                {detail.error ? (
                  <Alert status="danger">
                    <Alert.Indicator />
                    <Alert.Content>
                      <Alert.Title>{tDetail("error")}</Alert.Title>
                      <Alert.Description className="break-words">{detail.error}</Alert.Description>
                    </Alert.Content>
                  </Alert>
                ) : null}
                <Card variant="secondary">
                  <Card.Content>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                      {facts(detail).map((fact) => (
                        <div key={fact.id} className="min-w-0">
                          <dt className="text-xs text-muted">{fact.label}</dt>
                          <dd className="text-sm font-medium break-words text-foreground tabular-nums">{fact.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </Card.Content>
                </Card>

                <section className="space-y-3" aria-label={tDetail("caller")}>
                  <h3 className="text-sm font-semibold">{tDetail("caller")}</h3>
                  <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                    {detail.system ? (
                      <Field label={t("columns.caller")}>
                        {t("caller.system")}
                        <span className="block text-xs text-muted">{t("caller.feature", { feature: detail.system })}</span>
                      </Field>
                    ) : null}
                    <Field label={tDetail("key")}>
                      {detail.keyId && detail.keyLabel ? (
                        <Link href={`/keys/${encodeURIComponent(detail.keyId)}`} className="text-accent">
                          {detail.keyLabel}
                        </Link>
                      ) : (
                        label("key", detail.keyLabel, detail.keyId)
                      )}
                    </Field>
                    <Field label={t("columns.org")}>
                      {detail.orgId && detail.orgLabel ? (
                        <Link href={`/companies/${encodeURIComponent(detail.orgId)}`} className="text-accent">
                          {detail.orgLabel}
                        </Link>
                      ) : (
                        label("org", detail.orgLabel, detail.orgId)
                      )}
                    </Field>
                    <Field label={tDetail("member")}>{label("member", detail.memberLabel, detail.memberId)}</Field>
                    <Field label={tDetail("user")}>{label("user", detail.userLabel, detail.userId)}</Field>
                    <Field label={tDetail("team")}>{label("team", detail.teamLabel, detail.teamId)}</Field>
                    <Field label={t("columns.project")}>{label("project", detail.projectLabel, detail.projectId)}</Field>
                  </dl>
                </section>

                <Separator />
                <section className="space-y-3" aria-label={tDetail("request")}>
                  <h3 className="text-sm font-semibold">{tDetail("request")}</h3>
                  <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                    <Field label={tDetail("requestId")}>
                      <span className="flex min-w-0 items-center gap-1">
                        <span className="min-w-0 font-mono text-xs break-all">{detail.id}</span>
                        <CopyButton text={detail.id} label={tDetail("copyId")} />
                      </span>
                    </Field>
                    {detail.requestedModel && detail.requestedModel !== detail.model ? (
                      <Field label={tDetail("requestedModel")}>
                        <span className="font-mono text-xs break-all">{detail.requestedModel}</span>
                      </Field>
                    ) : null}
                    <Field label={t("columns.endpoint")}>
                      <span className="font-mono text-xs break-all">{detail.endpoint || tCommon("none")}</span>
                    </Field>
                    <Field label={tDetail("upstream")}>
                      {detail.upstreamModel
                        ? tDetail("upstreamValue", { provider: detail.provider, model: detail.upstreamModel })
                        : tCommon("none")}
                    </Field>
                    {detail.affinity ? (
                      <Field label={tDetail("affinity")}>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                          <span>{tDetail("affinityOutcome", { outcome: detail.affinity })}</span>
                          {detail.affinityKey ? (
                            <span className="flex min-w-0 items-center gap-1">
                              <code title={detail.affinityKey} className="font-mono text-xs text-muted">
                                {shortId(detail.affinityKey)}
                              </code>
                              <CopyButton text={detail.affinityKey} label={tDetail("copyAffinityKey")} />
                            </span>
                          ) : null}
                        </span>
                      </Field>
                    ) : null}
                    <Field label={tDetail("tag")}>{detail.tag ? <PiiText text={detail.tag} /> : tCommon("none")}</Field>
                    <Field label={t("labels.title")} wide>
                      {detail.labels.length ? <LabelChips labels={detail.labels} /> : tCommon("none")}
                    </Field>
                    <Field label={tDetail("session")} wide>
                      {detail.sessionId ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="min-w-0 font-mono text-xs break-all">
                            <PiiText text={detail.sessionId} />
                          </div>
                          {onOpenSession ? (
                            <Button size="sm" variant="secondary" onPress={() => onOpenSession(detail)}>
                              <Route size={14} aria-hidden />
                              {tDetail("openSession")}
                            </Button>
                          ) : null}
                        </div>
                      ) : (
                        tCommon("none")
                      )}
                    </Field>
                  </dl>
                </section>

                <Separator />
                <section className="space-y-3" aria-label={tDetail("privacy")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold">{tDetail("privacy")}</h3>
                    <PiiChip outcome={detail.outcome} piiMode={detail.piiMode} piiInput={detail.piiInput} piiOutput={detail.piiOutput} />
                    <GuardrailChip outcome={detail.outcome} guardInput={detail.guardInput} guardOutput={detail.guardOutput} />
                  </div>
                  <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
                    <Field label={tDetail("piiFilter")}>{tDetail("piiMode", { mode: detail.piiMode || "none" })}</Field>
                    <Field label={tDetail("piiPrompt")}>{entities(detail.piiInput)}</Field>
                    <Field label={tDetail("piiResponse")}>{entities(detail.piiOutput)}</Field>
                    <Field label={tDetail("guardPrompt")}>{hits(detail.guardInput)}</Field>
                    <Field label={tDetail("guardResponse")}>{hits(detail.guardOutput)}</Field>
                  </dl>
                  {detail.piiRestore ? <PiiRestore restore={detail.piiRestore} /> : null}
                  {detail.piiMode ? <p className="text-xs text-muted">{tDetail("piiStored", { mode: detail.piiMode })}</p> : null}
                </section>

                <Separator />
                <section className="space-y-3" aria-label={tDetail("content")}>
                  <h3 className="text-sm font-semibold">{tDetail("content")}</h3>
                  <LogContent detail={detail} />
                </section>
                {detail.canViewContent && detail.replayable ? (
                  <>
                    <Separator />
                    <LogReplay key={detail.id} requestId={detail.id} initialModel={detail.model} />
                  </>
                ) : null}
              </>
            )}
          </Drawer.Body>
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  );
}
