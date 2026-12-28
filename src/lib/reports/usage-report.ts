import "server-only";

import { createFormatter, createTranslator, type Messages } from "next-intl";
import db from "@/lib/db/prisma";
import { arrays } from "@/lib/db/sql";
import { formats } from "@/i18n/formats";
import { loadLocaleMessages } from "@/i18n/messages";
import { routing } from "@/i18n/routing";
import {
  CHARGEBACK_COLUMNS,
  chargebackRows,
  chargebackTable,
  groupByLabel,
  groupSpend,
  LABEL_SUMMARY_COLUMNS,
  labelBreakdown,
  labelSummaryTable,
  summarizeUsage,
  usageDays,
} from "@/lib/usage/usage-stats";
import { utcDay } from "@/lib/usage/bounds";
import { p95Latency, usageLabelGroups, usageNames, usageSlices } from "@/lib/usage/usage-totals";
import { toCsv } from "@/lib/export/csv";
import { exportIdentity } from "@/lib/export/identity";
import { usageStatsPdf } from "@/lib/export/usage-pdf";
import { errorFields } from "@/lib/logging/format";
import { logger } from "@/lib/logging/logger";
import { env } from "@/lib/env";
import { renderMailHtml } from "@/lib/mail/html";
import { mailEnabled, mailErrorCode, sendMail } from "@/lib/mail/send";
import { textList } from "@/lib/utils/lists";
import { lastCompletedPeriod, nextReportAt, REPORT_FORMATS, reportCadence } from "@/lib/reports/period";
import type { MailAttachment, MailInput } from "@/types/mail";
import type { ReportPeriod, UsageReportRow, UsageReportTarget, UsageReportView } from "@/types/reports";

const CLAIM_MS = 10 * 60_000;
const RETRY_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
const REPORT_LABEL_KEYS = 8;
const PDF_MODELS = 12;
const MAIL_MODELS = 8;

function mailError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

function fileStem(scope: string, period: ReportPeriod): string {
  const slug = scope
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 48);
  const stamp = period.start.toISOString().slice(0, period.cadence === "monthly" ? 7 : 10);
  return ["llmhub-usage", slug, stamp].filter(Boolean).join("-");
}

export function reportView(row: UsageReportRow, now = new Date()): UsageReportView {
  const cadence = reportCadence(row.cadence);
  return {
    id: row.id,
    orgId: row.orgId,
    teamId: row.teamId ?? "",
    cadence,
    format: REPORT_FORMATS.find((value) => value === row.format) ?? "pdf",
    locale: row.locale,
    recipients: row.recipients,
    enabled: row.enabled,
    lastSentAt: row.lastSentAt?.toISOString() ?? null,
    lastError: row.lastError,
    nextRunAt: nextReportAt(cadence, now).toISOString(),
  };
}

export async function buildReportMail(report: UsageReportTarget, period: ReportPeriod, now = new Date()): Promise<MailInput> {
  const locale = routing.locales.find((value) => value === report.locale) ?? routing.defaultLocale;
  const messages = (await loadLocaleMessages(locale, { Usage: true, Common: ["appName"] })) as Messages;
  const intl = { locale, messages, formats, timeZone: "UTC", now };
  const t = createTranslator({ ...intl, namespace: "Usage" });
  const tCommon = createTranslator({ ...intl, namespace: "Common" });
  const format = createFormatter({ locale, formats, timeZone: "UTC", now });
  const match = [{ orgId: report.orgId, ...(report.teamId ? { teamId: report.teamId } : {}) }];
  const day = { gte: utcDay(period.start), lt: utcDay(period.end) };
  const [rows, p95, labelGroups] = await Promise.all([
    usageSlices({ match, day }),
    p95Latency({ match, createdAt: { gte: period.start, lt: period.end } }),
    usageLabelGroups({ match, day }),
  ]);
  const summary = summarizeUsage(rows, usageDays(period.start, period.days));
  const chargeback = chargebackRows(rows);
  const byModel = groupSpend(rows, "model").slice(0, PDF_MODELS);
  const byLabel = [...labelGroups.entries()]
    .slice(0, REPORT_LABEL_KEYS)
    .map(([key, labeled]) => ({ key, rows: groupByLabel(labelBreakdown(rows, labeled)) }));
  const brand = tCommon("appName");
  const identity = exportIdentity();
  const scopeName = t("report.scope", {
    hasTeam: report.team ? "yes" : "no",
    org: report.org.alias,
    team: report.team?.alias ?? "",
  });
  const periodName = t("report.period", {
    cadence: period.cadence,
    start: period.start,
    range: format.dateTimeRange(period.start, new Date(period.end.getTime() - DAY_MS), "short"),
  });
  const stem = fileStem(scopeName, period);
  const attachments: MailAttachment[] = [];
  if (report.format !== "csv") {
    attachments.push({
      filename: `${stem}.pdf`,
      contentType: "application/pdf",
      content: usageStatsPdf({
        stats: { ...summary, p95Latency: p95, byModel, chargeback, byLabel },
        t,
        format,
        brand,
        instance: identity.instance,
        edition: identity.edition,
        period: periodName,
        scope: scopeName,
        generatedAt: now,
        dayDate: (day) => new Date(`${day}T00:00:00Z`),
      }),
    });
  }
  if (report.format !== "pdf") {
    attachments.push({
      filename: `${stem}.csv`,
      contentType: "text/csv; charset=utf-8",
      content: toCsv(chargebackTable(chargeback, await usageNames(rows)), CHARGEBACK_COLUMNS),
    });
    if (byLabel.length) {
      attachments.push({
        filename: `${stem}-labels.csv`,
        contentType: "text/csv; charset=utf-8",
        content: toCsv(labelSummaryTable(byLabel), LABEL_SUMMARY_COLUMNS),
      });
    }
  }
  const html = renderMailHtml({
    lang: locale,
    brand,
    title: t("pdf.title"),
    intro: t("report.intro", { scope: scopeName, period: periodName }),
    rows: [
      { label: t("metrics.spend"), value: format.number(summary.spend, "money") },
      { label: t("metrics.requests"), value: format.number(summary.count, "integer") },
      { label: t("metrics.errors"), value: format.number(summary.errors, "integer") },
      { label: t("metrics.tokens"), value: format.number(summary.tokens, "integer") },
    ],
    table: {
      caption: t("pdf.byModel"),
      columns: [{ label: t("pdf.colModel") }, { label: t("pdf.colSpend"), align: "end" }, { label: t("pdf.colShare"), align: "end" }],
      rows: byModel
        .slice(0, MAIL_MODELS)
        .map((row) => [
          row.name,
          format.number(row.spend, "money"),
          format.number(summary.spend > 0 ? row.spend / summary.spend : 0, "percent"),
        ]),
    },
    paragraphs: [...(byModel.length ? [] : [t("pdf.noSpend")]), t("report.files", { format: report.format })],
    action: { label: t("report.open", { brand }), href: new URL("/usage", env.NEXT_PUBLIC_APP_URL).toString() },
    footer: t("report.footer", { brand }),
  });
  return {
    to: report.recipients,
    subject: t("report.subject", { brand, scope: scopeName, period: periodName }),
    text: t("report.body", {
      brand,
      scope: scopeName,
      period: periodName,
      spend: summary.spend,
      requests: summary.count,
      errors: summary.errors,
      tokens: summary.tokens,
      format: report.format,
    }),
    html,
    attachments,
  };
}

export async function deliverUsageReport(id: string, period: ReportPeriod, now = new Date()): Promise<void> {
  const row = await db.orm.public.UsageReport.where({ id })
    .select("id", "orgId", "teamId", "format", "locale", "recipients")
    .include("org", (org) => org.select("alias"))
    .include("team", (team) => team.select("alias"))
    .first();
  if (!row?.org) throw mailError("NOT_FOUND");
  const report: UsageReportTarget = { ...row, recipients: textList(row.recipients), org: row.org };
  if (!report.recipients.length) throw mailError("RECIPIENTS_REQUIRED");
  const result = await sendMail(await buildReportMail(report, period, now));
  if (!result.sent) throw mailError("MAIL_DISABLED");
}

export async function runUsageReports(now = new Date()): Promise<number> {
  if (!mailEnabled()) return 0;
  const due = await db.orm.public.UsageReport.where((report, { fns }) =>
    fns.and(
      report.enabled.eq(true),
      arrays.isNotEmpty(fns, report.recipients),
      fns.or(report.claimedUntil.isNull(), report.claimedUntil.lt(now)),
    ),
  )
    .select("id", "cadence", "lastPeriod")
    .all();
  let sent = 0;
  for (const report of due) {
    const period = lastCompletedPeriod(reportCadence(report.cadence), now);
    if (report.lastPeriod === period.key) continue;
    const claimed = await db.orm.public.UsageReport.where({
      id: report.id,
      enabled: true,
      cadence: report.cadence,
      lastPeriod: report.lastPeriod,
    })
      .where((row, { fns }) => fns.or(row.claimedUntil.isNull(), row.claimedUntil.lt(now)))
      .updateAndCount({ claimedUntil: new Date(now.getTime() + CLAIM_MS) });
    if (claimed !== 1) continue;
    try {
      await deliverUsageReport(report.id, period, now);
      await db.orm.public.UsageReport.where({ id: report.id, cadence: report.cadence }).updateAndCount({
        lastPeriod: period.key,
        lastSentAt: now,
        lastError: "",
        claimedUntil: null,
      });
      sent += 1;
    } catch (err) {
      const code = mailErrorCode(err);
      logger.warn("report.send_failed", { reportId: report.id, err: code });
      await db.orm.public.UsageReport.where({ id: report.id })
        .updateAndCount({ lastError: code, claimedUntil: new Date(now.getTime() + RETRY_MS) })
        .catch((stateErr) => {
          logger.error("report.state_update_failed", { reportId: report.id, ...errorFields(stateErr) });
        });
    }
  }
  return sent;
}
