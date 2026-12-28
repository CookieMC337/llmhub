"use client";

import { useState } from "react";
import { Button, Table } from "@heroui/react";
import { Activity, Coins, FileText, ScrollText } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import EmptyState from "@/components/console/empty-state";
import RowCard from "@/components/console/row-cards";
import type { ColumnSort } from "@/components/console/table-sort";
import type { loadLogsAction } from "../_action";
import type { LogKind, RequestLogRow } from "@/types/logs";
import GuardrailChip from "./guardrail-chip";
import LabelChips from "./label-chips";
import PiiChip from "./pii-chip";
import StatusChip from "./status-chip";
import LogRows from "./log-rows";
import { useCallerLabels } from "./session-cells";

type LogView = Exclude<LogKind, "sessions">;

function guarded(row: RequestLogRow): boolean {
  return row.outcome === "guardrail_blocked" || row.guardInput.length > 0 || row.guardOutput.length > 0;
}

function epochMs(value: string): number | null {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? null : parsed;
}

export type LogsPayload = Exclude<Awaited<ReturnType<typeof loadLogsAction>>, { ok: false }>;

export default function LogTable({ kind, logs, onOpen }: { kind: LogView; logs: LogsPayload; onOpen: (row: RequestLogRow) => void }) {
  const t = useTranslations("Logs");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const labels = useCallerLabels();
  const [sorts, setSorts] = useState<Partial<Record<LogView, ColumnSort>>>({});
  const sort = sorts[kind] ?? null;
  function onSort(next: ColumnSort) {
    setSorts((current) => ({ ...current, [kind]: next }));
  }

  function time(value: string) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : format.dateTime(date, "zoned");
  }

  function keyLabel(row: RequestLogRow) {
    return row.system ? t("caller.system") : labels.key(row);
  }

  function keyCell(row: RequestLogRow) {
    const label = keyLabel(row);
    if (row.system || !row.keyId || !row.keyLabel) return <span className="text-sm break-words">{label}</span>;
    return (
      <Link href={`/keys/${encodeURIComponent(row.keyId)}`} className="text-sm break-words text-accent">
        {label}
      </Link>
    );
  }

  function caller(row: RequestLogRow) {
    return (
      <div className="min-w-32">
        {keyCell(row)}
        {row.system || row.memberId || row.userId ? (
          <p className="text-xs break-words text-muted">{row.system ? t("caller.feature", { feature: row.system }) : labels.person(row)}</p>
        ) : null}
      </div>
    );
  }

  function usage(row: RequestLogRow) {
    return (
      <div className="min-w-0 tabular-nums">
        <p className="text-sm whitespace-nowrap">{t("tokenFlow", { prompt: row.promptTokens, completion: row.completionTokens })}</p>
        <p className="text-xs whitespace-nowrap text-muted">
          {t("costLatency", { cost: format.number(row.cost, "money"), latency: row.latencyMs })}
        </p>
      </div>
    );
  }

  function hasChecks(row: RequestLogRow) {
    return Boolean(row.piiMode) || row.piiInput.length > 0 || row.piiOutput.length > 0 || guarded(row);
  }

  function statusChip(row: RequestLogRow) {
    return <StatusChip status={row.status} outcome={row.outcome} />;
  }

  function policyChips(row: RequestLogRow) {
    return (
      <>
        {row.piiMode || !guarded(row) ? (
          <PiiChip outcome={row.outcome} piiMode={row.piiMode} piiInput={row.piiInput} piiOutput={row.piiOutput} />
        ) : null}
        <GuardrailChip outcome={row.outcome} guardInput={row.guardInput} guardOutput={row.guardOutput} />
      </>
    );
  }

  function detailButton(row: RequestLogRow) {
    return (
      <Button isIconOnly size="sm" variant="ghost" aria-label={t("openDetails", { model: row.model })} onPress={() => onOpen(row)}>
        <FileText size={14} aria-hidden />
      </Button>
    );
  }

  function requestedModelLine(row: RequestLogRow) {
    if (!row.requestedModel || row.requestedModel === row.model) return null;
    return <span className="block text-xs break-words text-muted">{t("requestedAs", { model: row.requestedModel })}</span>;
  }

  function changesCell(row: LogsPayload["audit"][number]) {
    return (
      <code title={[row.before, row.after].filter(Boolean).join("\n")} className="line-clamp-2 max-w-md font-mono text-xs break-all text-muted">
        {row.after || row.before || "—"}
      </code>
    );
  }

  if (kind === "requests") {
    if (!logs.requests.length) return <EmptyState icon={Activity} title={t("emptyRequests")} description={t("emptyRequestsHint")} />;
    return (
      <LogRows
        key={kind}
        label={t("tabs.requests")}
        rows={logs.requests}
        sort={sort}
        onSort={onSort}
        columns={[
          { id: "model", value: (row) => row.model || null },
          { id: "time", value: (row) => epochMs(row.createdAt) },
          { id: "caller", value: keyLabel },
          { id: "status", value: (row) => row.status },
          { id: "usage", value: (row) => row.promptTokens + row.completionTokens },
          { id: "pii", value: (row) => (hasChecks(row) ? row.piiMode || row.outcome || null : null) },
        ]}
        className="min-w-5xl"
        actions
        cardHeight={176}
        rowHeight={80}
        renderCard={(row) => (
          <RowCard
            title={<span className="break-words">{row.model}</span>}
            description={
              <>
                {requestedModelLine(row)}
                {time(row.createdAt)}
                <span className="block font-mono text-xs break-words">{row.endpoint || tCommon("none")}</span>
              </>
            }
            aside={detailButton(row)}
            chips={
              <>
                {statusChip(row)}
                {hasChecks(row) ? policyChips(row) : null}
              </>
            }
            details={[
              { label: t("columns.caller"), value: caller(row) },
              { label: t("columns.usage"), value: usage(row) },
              ...(row.labels.length ? [{ label: t("labels.title"), value: <LabelChips labels={row.labels} />, wide: true }] : []),
            ]}
          />
        )}
        renderRow={(row) => (
          <Table.Row id={row.id}>
            <Table.Cell>
              <div className="max-w-xs min-w-44">
                <p className="text-sm font-medium break-words">{row.model}</p>
                {requestedModelLine(row)}
                <p className="font-mono text-xs break-words text-muted">{row.endpoint || tCommon("none")}</p>
                {row.labels.length ? (
                  <div className="mt-1">
                    <LabelChips labels={row.labels} />
                  </div>
                ) : null}
              </div>
            </Table.Cell>
            <Table.Cell>
              <span className="text-sm whitespace-nowrap text-muted tabular-nums">{time(row.createdAt)}</span>
            </Table.Cell>
            <Table.Cell>{caller(row)}</Table.Cell>
            <Table.Cell>{statusChip(row)}</Table.Cell>
            <Table.Cell>{usage(row)}</Table.Cell>
            <Table.Cell>{hasChecks(row) ? <div className="flex flex-wrap gap-1">{policyChips(row)}</div> : null}</Table.Cell>
            <Table.Cell>{detailButton(row)}</Table.Cell>
          </Table.Row>
        )}
      />
    );
  }

  if (kind === "spend") {
    if (!logs.spend.length) return <EmptyState icon={Coins} title={t("emptySpend")} description={t("emptySpendHint")} />;
    return (
      <LogRows
        key={kind}
        label={t("tabs.spend")}
        rows={logs.spend}
        sort={sort}
        onSort={onSort}
        columns={[
          { id: "time", value: (row) => epochMs(row.createdAt) },
          { id: "model", value: (row) => row.model || null },
          { id: "spend", value: (row) => row.spend },
          { id: "tokens", value: (row) => row.promptTokens + row.completionTokens },
        ]}
        cardHeight={144}
        rowHeight={56}
        renderCard={(row) => (
          <RowCard
            title={row.model}
            description={time(row.createdAt)}
            details={[
              { label: t("columns.spend"), value: format.number(row.spend, "money") },
              {
                label: t("columns.tokens"),
                value: t("tokenSplit", { prompt: row.promptTokens, completion: row.completionTokens }),
              },
            ]}
          />
        )}
        renderRow={(row) => (
          <Table.Row id={row.id}>
            <Table.Cell>{time(row.createdAt)}</Table.Cell>
            <Table.Cell>{row.model}</Table.Cell>
            <Table.Cell>{format.number(row.spend, "money")}</Table.Cell>
            <Table.Cell>{t("tokenSplit", { prompt: row.promptTokens, completion: row.completionTokens })}</Table.Cell>
          </Table.Row>
        )}
      />
    );
  }

  if (!logs.audit.length) return <EmptyState icon={ScrollText} title={t("emptyAudit")} description={t("emptyAuditHint")} />;
  return (
    <LogRows
      key={kind}
      label={t("tabs.audit")}
      rows={logs.audit}
      sort={sort}
      onSort={onSort}
      columns={[
        { id: "time", value: (row) => epochMs(row.createdAt) },
        { id: "actor", value: (row) => row.actor || null },
        { id: "action", value: (row) => row.action || null },
        { id: "object", value: (row) => (row.objectType + " " + row.objectId).trim() || null },
        { id: "changes", value: (row) => row.after || row.before || null },
      ]}
      cardHeight={160}
      rowHeight={64}
      renderCard={(row) => (
        <RowCard
          title={row.action}
          description={time(row.createdAt)}
          details={[
            { label: t("columns.actor"), value: row.actor },
            {
              label: t("columns.object"),
              value: t("objectRef", { objectType: row.objectType, objectId: row.objectId }),
            },
            { label: t("columns.changes"), value: changesCell(row), wide: true },
          ]}
        />
      )}
      renderRow={(row) => (
        <Table.Row id={row.id}>
          <Table.Cell>{time(row.createdAt)}</Table.Cell>
          <Table.Cell>{row.actor}</Table.Cell>
          <Table.Cell>{row.action}</Table.Cell>
          <Table.Cell>{t("objectRef", { objectType: row.objectType, objectId: row.objectId })}</Table.Cell>
          <Table.Cell>{changesCell(row)}</Table.Cell>
        </Table.Row>
      )}
    />
  );
}
