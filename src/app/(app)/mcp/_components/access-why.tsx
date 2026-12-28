"use client";

import { Alert, Button, buttonVariants, Card } from "@heroui/react";
import { CircleCheck, CircleX, KeyRound, Pencil, Share2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { LoadError, SectionLoading } from "@/components/console/page-status";
import { Link } from "@/i18n/routing";
import { useActionData } from "@/lib/hooks/use-action-data";
import type { McpDiagnosis, McpDiagnosisStep, McpDiagnosisSubject } from "@/types/mcp";
import { diagnoseMcpAccessAction } from "../_action";
import { useAccessText } from "./access-text";
import { firstFailure, fixOf, type DiagnosisFix } from "./access-view";
import TargetPicker, { type TargetGroup } from "./target-picker";

export const TOKEN_SUBJECT = "token";

export function subjectOf(value: string): McpDiagnosisSubject | null {
  const index = value.indexOf(":");
  if (index < 0) return null;
  const kind = value.slice(0, index);
  const id = value.slice(index + 1);
  if (!id) return null;
  if (kind === TOKEN_SUBJECT || kind === "key") return { kind: "key", id };
  if (kind === "user" || kind === "member" || kind === "project") return { kind, id };
  return null;
}

function hintKind(step: McpDiagnosisStep, fix: DiagnosisFix): string {
  if (fix.kind === "owner") return "owner";
  if (step.check === "credentials" && (step.missing === "personal" || step.missing === "person_only")) return step.missing;
  return "";
}

function Diagnosis({
  serverId,
  serverName,
  subject,
  canEdit,
  connectionHref,
  onFix,
}: {
  serverId: string;
  serverName: string;
  subject: McpDiagnosisSubject;
  canEdit: boolean;
  connectionHref: string;
  onFix: (fix: DiagnosisFix, diagnosis: McpDiagnosis) => void;
}) {
  const t = useTranslations("McpAccess.why");
  const text = useAccessText();
  const state = useActionData(() => diagnoseMcpAccessAction({ serverId, subject }));
  const loaded = state.data;

  if (!loaded) {
    return state.error ? (
      <div className="space-y-2">
        <p className="text-sm text-danger">{t("failed")}</p>
        <LoadError state={state} />
      </div>
    ) : (
      <SectionLoading shape="list" rows={4} />
    );
  }

  const diagnosis: McpDiagnosis = loaded;
  const failure = firstFailure(diagnosis);
  const fix = failure ? fixOf(failure, diagnosis.subject) : { kind: "none" as const };
  const label = diagnosis.subject.label;
  const hint = failure ? hintKind(failure, fix) : "";

  function fixAction() {
    if (fix.kind === "connection") {
      return (
        <Link href={connectionHref} className={buttonVariants({ size: "sm", variant: "secondary" })}>
          <KeyRound size={14} aria-hidden />
          {t("fix", { kind: "connection", label })}
        </Link>
      );
    }
    if (fix.kind === "keyServers") {
      return (
        <Link href={`/keys/${diagnosis.subject.id}?tab=access`} className={buttonVariants({ size: "sm", variant: "secondary" })}>
          <Pencil size={14} aria-hidden />
          {t("fix", { kind: "keyServers", label })}
        </Link>
      );
    }
    if (!canEdit || (fix.kind !== "grant" && fix.kind !== "edit")) return null;
    return (
      <Button size="sm" variant="secondary" onPress={() => onFix(fix, diagnosis)}>
        {fix.kind === "grant" ? <Share2 size={14} aria-hidden /> : <Pencil size={14} aria-hidden />}
        {t("fix", { kind: fix.kind, label })}
      </Button>
    );
  }

  return (
    <div className="space-y-4">
      {diagnosis.subject.active ? null : (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t("inactive", { label })}</Alert.Description>
          </Alert.Content>
        </Alert>
      )}
      <p className={diagnosis.ready ? "text-sm font-medium text-success" : "text-sm font-medium text-danger"} role="status">
        {diagnosis.ready
          ? t("ready", { label, name: serverName, count: diagnosis.tools.length, level: diagnosis.level })
          : t("notReady", { label, name: serverName })}
      </p>
      {diagnosis.chat && diagnosis.chat.injected < diagnosis.chat.offered ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t("chatLimited.title", { injected: diagnosis.chat.injected, offered: diagnosis.chat.offered })}</Alert.Title>
            <Alert.Description>
              {t("chatLimited.description", { label, limit: diagnosis.chat.limit, servers: diagnosis.chat.servers })}
            </Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      <ol aria-label={t("steps")} className="space-y-1">
        {diagnosis.steps.map((step) => {
          const Icon = step.ok ? CircleCheck : CircleX;
          const line = (
            <div className="flex items-start gap-2">
              <Icon size={16} aria-hidden className={step.ok ? "mt-0.5 shrink-0 text-success" : "mt-0.5 shrink-0 text-danger"} />
              <span className="sr-only">{t("stepState", { ok: step.ok ? "yes" : "no" })}</span>
              <span className="min-w-0 text-sm break-words text-foreground">{text.step(step)}</span>
            </div>
          );
          if (step !== failure)
            return (
              <li key={step.check} className="px-3 py-1.5">
                {line}
              </li>
            );
          const action = fixAction();
          return (
            <li key={step.check}>
              <Card variant="secondary" className="bg-danger/8">
                {line}
                {hint ? <p className="text-sm text-muted">{t("fixHint", { kind: hint, label })}</p> : null}
                {action ? <div className="flex flex-wrap gap-2">{action}</div> : null}
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default function AccessWhy({
  serverId,
  serverName,
  groups,
  subject,
  revision,
  onSubject,
  canEdit,
  onFix,
}: {
  serverId: string;
  serverName: string;
  groups: TargetGroup[];
  subject: string;
  revision: number;
  onSubject: (value: string) => void;
  canEdit: boolean;
  onFix: (fix: DiagnosisFix, diagnosis: McpDiagnosis) => void;
}) {
  const t = useTranslations("McpAccess.why");
  const parsed = subjectOf(subject);

  return (
    <section className="space-y-4" aria-labelledby="mcp-access-why">
      <div className="space-y-1">
        <h2 id="mcp-access-why" className="text-base font-semibold text-foreground">
          {t("title")}
        </h2>
        <p className="text-sm text-muted">{t("hint")}</p>
      </div>
      <Card>
        <Card.Content className="space-y-5">
          <div className="max-w-md">
            <TargetPicker label={t("subject")} placeholder={t("placeholder")} groups={groups} value={subject} onChange={onSubject} />
          </div>
          {parsed ? (
            <Diagnosis
              key={`${subject}:${revision}`}
              serverId={serverId}
              serverName={serverName}
              subject={parsed}
              canEdit={canEdit}
              connectionHref={`/mcp/${serverId}?tab=connection`}
              onFix={onFix}
            />
          ) : null}
        </Card.Content>
      </Card>
    </section>
  );
}
