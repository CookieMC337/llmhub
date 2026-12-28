import assert from "node:assert/strict";
import { test, beforeEach } from "bun:test";
import { createTranslator, type Messages } from "next-intl";
import { formats } from "@/i18n/formats";
import { loadLocaleMessages } from "@/i18n/messages";
import { budgetPeriod, exhaustionParts, parseBudgetPeriodParts } from "@/lib/utils/budget";
import { parseBudgetDurationMs, periodElapsed } from "@/lib/gateway/billing/period";
import { forecastBudget, spendWindow } from "@/lib/usage/forecast";
import { appBudgetSchema } from "@/schemas/app/budgets";
import { recordedDb, type DbHandler } from "./support/recorded-db";
import { matchesWhere } from "./support/db-match";

type Row = Record<string, unknown>;

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const HOLDER_TABLES = ["VirtualKey", "User", "Member", "Team", "Organization", "Project"] as const;

const tables = new Map<string, Map<string, Row>>();
let alertState: Record<string, string> = {};

function table(model: string): Map<string, Row> {
  const rows = tables.get(model) ?? new Map<string, Row>();
  tables.set(model, rows);
  return rows;
}

function holderHandlers(model: string): Record<string, DbHandler> {
  return {
    all: (call) => [...table(model).values()].filter((row) => matchesWhere(row, call.where)).map((row) => ({ ...row })),
    updateAndCount: (call) => {
      const [where] = call.where as Row[];
      if ((call.data as Row).spend !== "0" || where?.id === undefined) return 0;
      const rows = [...table(model).values()].filter((row) => matchesWhere(row, call.where));
      for (const row of rows) Object.assign(row, call.data);
      return rows.length;
    },
  };
}

recordedDb.base = {
  ...Object.fromEntries(HOLDER_TABLES.map((model) => [model, holderHandlers(model)])),
  Setting: {
    first: (call) => {
      const [where] = call.where as Row[];
      if (where?.key === "budget_alert_state") {
        return { key: "budget_alert_state", value: JSON.stringify(alertState) };
      }
      return null;
    },
    upsert: (call) => {
      const { create } = call.data as { create: { key: string; value: string } };
      if (create?.key === "budget_alert_state") {
        alertState = JSON.parse(create.value) as Record<string, string>;
      }
      return create;
    },
  },
};

beforeEach(() => {
  recordedDb.reset();
  tables.clear();
  alertState = {};
});

test("budgetPeriod normalizes hourly and day periods and rejects invalid inputs", () => {
  assert.equal(budgetPeriod(""), "");
  assert.equal(budgetPeriod("  "), "");
  assert.equal(budgetPeriod("hourly"), "1h");
  assert.equal(budgetPeriod(" Hourly "), "1h");
  assert.equal(budgetPeriod("1h"), "1h");
  assert.equal(budgetPeriod("5h"), "5h");
  assert.equal(budgetPeriod("12h"), "12h");
  assert.equal(budgetPeriod("24h"), "24h");
  assert.equal(budgetPeriod("168h"), "168h");
  assert.equal(budgetPeriod("daily"), "1d");
  assert.equal(budgetPeriod("1d"), "1d");
  assert.equal(budgetPeriod("weekly"), "7d");
  assert.equal(budgetPeriod("7d"), "7d");
  assert.equal(budgetPeriod("monthly"), "30d");
  assert.equal(budgetPeriod("1mo"), "30d");
  assert.equal(budgetPeriod("30d"), "30d");
  assert.equal(budgetPeriod("366d"), "366d");

  assert.equal(budgetPeriod("0h"), null);
  assert.equal(budgetPeriod("169h"), null);
  assert.equal(budgetPeriod("-1h"), null);
  assert.equal(budgetPeriod("5m"), null);
  assert.equal(budgetPeriod("0d"), null);
  assert.equal(budgetPeriod("367d"), null);
  assert.equal(budgetPeriod("1000h"), null);
  assert.equal(budgetPeriod("invalid"), null);
});

test("parseBudgetPeriodParts returns unit and count for hours and days", () => {
  assert.equal(parseBudgetPeriodParts(""), null);
  assert.equal(parseBudgetPeriodParts("0h"), null);
  assert.equal(parseBudgetPeriodParts("169h"), null);
  assert.equal(parseBudgetPeriodParts("5m"), null);
  assert.deepEqual(parseBudgetPeriodParts("hourly"), { unit: "hour", count: 1 });
  assert.deepEqual(parseBudgetPeriodParts("1h"), { unit: "hour", count: 1 });
  assert.deepEqual(parseBudgetPeriodParts("5h"), { unit: "hour", count: 5 });
  assert.deepEqual(parseBudgetPeriodParts("12h"), { unit: "hour", count: 12 });
  assert.deepEqual(parseBudgetPeriodParts("168h"), { unit: "hour", count: 168 });
  assert.deepEqual(parseBudgetPeriodParts("daily"), { unit: "day", count: 1 });
  assert.deepEqual(parseBudgetPeriodParts("weekly"), { unit: "day", count: 7 });
  assert.deepEqual(parseBudgetPeriodParts("monthly"), { unit: "day", count: 30 });
  assert.deepEqual(parseBudgetPeriodParts("14d"), { unit: "day", count: 14 });
});

test("parseBudgetDurationMs and periodElapsed support hourly windows", () => {
  assert.equal(parseBudgetDurationMs("hourly"), HOUR_MS);
  assert.equal(parseBudgetDurationMs("1h"), HOUR_MS);
  assert.equal(parseBudgetDurationMs("5h"), 5 * HOUR_MS);
  assert.equal(parseBudgetDurationMs("12h"), 12 * HOUR_MS);
  assert.equal(parseBudgetDurationMs("168h"), 168 * HOUR_MS);
  assert.equal(parseBudgetDurationMs("0h"), null);
  assert.equal(parseBudgetDurationMs("169h"), null);
  assert.equal(parseBudgetDurationMs("5m"), null);
  assert.equal(parseBudgetDurationMs("1d"), DAY_MS);
  assert.equal(parseBudgetDurationMs("366d"), 366 * DAY_MS);
  assert.equal(parseBudgetDurationMs("367d"), null);

  const resetAt = new Date("2026-10-12T10:00:00.000Z");
  const atFourFiftyNine = new Date("2026-10-12T14:59:00.000Z");
  const atFiveHours = new Date("2026-10-12T15:00:00.000Z");
  assert.equal(periodElapsed("5h", resetAt, atFourFiftyNine), false);
  assert.equal(periodElapsed("5h", resetAt, atFiveHours), true);
  assert.equal(periodElapsed("1h", resetAt, new Date("2026-10-12T10:59:59.999Z")), false);
  assert.equal(periodElapsed("1h", resetAt, new Date("2026-10-12T11:00:00.000Z")), true);
});

test("forecastBudget computes accurate sub-day burn rates without clamping to 1 day", () => {
  const start = new Date("2026-10-12T10:00:00.000Z");
  const twoHoursLater = new Date("2026-10-12T12:00:00.000Z");
  const win = spendWindow({ budgetDuration: "5h", spendResetAt: start, createdAt: start }, twoHoursLater);
  assert.ok(Math.abs(win.elapsedDays - 2 / 24) < 1e-12);
  assert.ok(Math.abs((win.remainingDays ?? 0) - 3 / 24) < 1e-12);

  const fast = forecastBudget(50, 100, win.elapsedDays, win.remainingDays);
  assert.ok(Math.abs(fast.dailyAvg - 600) < 1e-9);
  assert.ok(Math.abs((fast.daysToExhaust ?? 0) - 2 / 24) < 1e-12);
  assert.equal(fast.pctUsed, 0.5);

  const slow = forecastBudget(20, 100, win.elapsedDays, win.remainingDays);
  assert.equal(slow.daysToExhaust, null);
  assert.equal(slow.pctUsed, 0.2);

  const oneHourWin = spendWindow({ budgetDuration: "1h", spendResetAt: start, createdAt: start }, new Date("2026-10-12T10:20:00.000Z"));
  const oneHourForecast = forecastBudget(5, 10, oneHourWin.elapsedDays, oneHourWin.remainingDays);
  assert.ok(Math.abs((oneHourForecast.daysToExhaust ?? 0) - 20 / 1440) < 1e-12);

  const zeroElapsed = forecastBudget(5, 100, 0, 5 / 24);
  assert.ok(Number.isFinite(zeroElapsed.dailyAvg));
  assert.ok(Number.isFinite(zeroElapsed.projectedMonth));

  const multiDay = forecastBudget(30, 100, 3, 30);
  assert.equal(multiDay.dailyAvg, 10);
  assert.equal(multiDay.projectedMonth, 300);
  assert.equal(multiDay.daysToExhaust, 7);

  const multiDayEarly = forecastBudget(30, 100, 0.25, 29.75);
  assert.equal(multiDayEarly.dailyAvg, 30);
  assert.equal(multiDayEarly.projectedMonth, 900);
});

test("exhaustionParts formats sub-day hours cleanly without rounding up to 1 day", () => {
  assert.deepEqual(exhaustionParts(0), { unit: "hour", count: 0 });
  assert.deepEqual(exhaustionParts(0.5 / 24), { unit: "hour", count: 0 });
  assert.deepEqual(exhaustionParts(1 / 24), { unit: "hour", count: 1 });
  assert.deepEqual(exhaustionParts(2 / 24), { unit: "hour", count: 2 });
  assert.deepEqual(exhaustionParts(12 / 24), { unit: "hour", count: 12 });
  assert.deepEqual(exhaustionParts(23 / 24), { unit: "hour", count: 23 });
  assert.deepEqual(exhaustionParts(23.6 / 24), { unit: "day", count: 1 });
  assert.deepEqual(exhaustionParts(1), { unit: "day", count: 1 });
  assert.deepEqual(exhaustionParts(4.2), { unit: "day", count: 5 });
});

test("runSpendResets filters out empty budgetDuration rows and resets elapsed hourly windows", async () => {
  const { runSpendResets } = await import("@/worker/jobs");
  const now = new Date("2026-10-12T15:00:00.000Z");
  const elapsedReset = new Date("2026-10-12T10:00:00.000Z");
  const freshReset = new Date("2026-10-12T10:01:00.000Z");
  table("VirtualKey").set("key_elapsed", {
    id: "key_elapsed",
    spend: 25,
    budgetDuration: "5h",
    spendResetAt: elapsedReset,
    createdAt: elapsedReset,
  });
  table("VirtualKey").set("key_fresh", {
    id: "key_fresh",
    spend: 25,
    budgetDuration: "5h",
    spendResetAt: freshReset,
    createdAt: freshReset,
  });
  table("VirtualKey").set("key_lifetime", {
    id: "key_lifetime",
    spend: 25,
    budgetDuration: "",
    spendResetAt: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  });

  const count = await runSpendResets(now);
  assert.equal(count, 1);
  assert.equal(table("VirtualKey").get("key_elapsed")!.spend, "0");
  assert.equal(table("VirtualKey").get("key_fresh")!.spend, 25);
  assert.equal(table("VirtualKey").get("key_lifetime")!.spend, 25);

  const keyRead = recordedDb.called("VirtualKey", "all")[0];
  assert.ok(keyRead);
  assert.deepEqual(keyRead.where, [{ field: "budgetDuration", op: "neq", args: [""] }]);
});

test("budgetAlertStamp and runBudgetAlerts re-fire across spendResetAt windows", async () => {
  const { budgetAlertStamp, runBudgetAlerts } = await import("@/worker/jobs");
  const window1 = new Date("2026-10-12T10:00:00.000Z");
  const window2 = new Date("2026-10-12T15:00:00.000Z");

  assert.equal(budgetAlertStamp(100, 80, "open"), "100:80");
  assert.equal(budgetAlertStamp(100, 80, window1.toISOString()), `100:80:${window1.toISOString()}`);
  assert.notEqual(budgetAlertStamp(100, 80, window1.toISOString()), budgetAlertStamp(100, 80, window2.toISOString()));

  table("Project").set("proj_hourly", {
    id: "proj_hourly",
    alias: "Hourly Worker",
    orgId: "org_1",
    spend: "85",
    maxBudget: "100",
    budgetDuration: "5h",
    spendResetAt: window1,
    createdAt: window1,
  });

  assert.equal(await runBudgetAlerts(), 1);
  assert.equal(alertState["project:proj_hourly"], `100:80:${window1.toISOString()}`);

  assert.equal(await runBudgetAlerts(), 0);

  table("Project").get("proj_hourly")!.spendResetAt = window2;
  assert.equal(await runBudgetAlerts(), 1);
  assert.equal(alertState["project:proj_hourly"], `100:80:${window2.toISOString()}`);
});

test("appBudgetSchema accepts hourly windows and reports updated error message", () => {
  for (const duration of ["", "hourly", "1h", "5h", "12h", "168h", "daily", "30d"]) {
    assert.equal(appBudgetSchema.safeParse({ maxBudget: 50, budgetDuration: duration }).success, true, duration);
  }
  const invalid = appBudgetSchema.safeParse({ maxBudget: 50, budgetDuration: "5m" });
  assert.equal(invalid.success, false);
  assert.equal(invalid.error.issues[0]?.message, "use hourly, daily, weekly, monthly, an hour count like 5h, or a day count like 30d");
  assert.equal(appBudgetSchema.safeParse({ maxBudget: 50, budgetDuration: "0h" }).success, false);
  assert.equal(appBudgetSchema.safeParse({ maxBudget: 50, budgetDuration: "169h" }).success, false);
});

test("Budgets localization formats hourly periods and sub-day exhaustion in EN and DE", async () => {
  const enMessages = (await loadLocaleMessages("en", { Budgets: true })) as Messages;
  const deMessages = (await loadLocaleMessages("de", { Budgets: true })) as Messages;
  const tEn = createTranslator({ locale: "en", messages: enMessages, namespace: "Budgets", formats });
  const tDe = createTranslator({ locale: "de", messages: deMessages, namespace: "Budgets", formats });

  assert.equal(tEn("periodCustom", { unit: "hour", count: 5 }), "Every 5 hours");
  assert.equal(tDe("periodCustom", { unit: "hour", count: 5 }), "Alle 5 Stunden");
  assert.equal(tEn("periodCustom", { unit: "hour", count: 1 }), "Every hour");
  assert.equal(tDe("periodCustom", { unit: "hour", count: 1 }), "Jede Stunde");
  assert.equal(tEn("periodCustom", { unit: "day", count: 14 }), "Every 14 days");
  assert.equal(tDe("periodCustom", { unit: "day", count: 14 }), "Alle 14 Tage");

  assert.equal(tEn("periods", { period: "hourly" }), "Hourly");
  assert.equal(tEn("periods", { period: "5h" }), "5 hours");
  assert.equal(tEn("periods", { period: "12h" }), "12 hours");
  assert.equal(tDe("periods", { period: "hourly" }), "Stündlich");
  assert.equal(tDe("periods", { period: "5h" }), "5 Stunden");
  assert.equal(tDe("periods", { period: "12h" }), "12 Stunden");

  assert.equal(tEn("exhausts", { unit: "hour", count: 0 }), "At the current pace the budget runs out in less than an hour.");
  assert.equal(tEn("exhausts", { unit: "hour", count: 2 }), "At the current pace the budget runs out in 2 hours.");
  assert.equal(tDe("exhausts", { unit: "hour", count: 0 }), "Beim aktuellen Tempo ist das Budget in weniger als einer Stunde aufgebraucht.");
  assert.equal(tDe("exhausts", { unit: "hour", count: 2 }), "Beim aktuellen Tempo ist das Budget in 2 Stunden aufgebraucht.");
});
