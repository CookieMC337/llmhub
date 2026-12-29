"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, Spinner, toast, useOverlayState } from "@heroui/react";
import { Power, PowerOff, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useErrorToast } from "@/components/console/use-error-toast";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import { MAX_BULK_MODELS } from "@/schemas/models";
import type { ActionResult } from "@/types/actions";
import type { BulkFailure, BulkResult } from "@/types/models";
import BulkDeleteDialog from "./bulk-delete-dialog";
import BulkReport from "./bulk-report";
import { targetsOf, type BulkAction, type BulkRow } from "./model-selection";
import SelectBox from "./select-box";
import type { ModelSelection } from "./use-model-selection";

const ACTIONS = [
  { id: "enable", icon: Power, variant: "secondary" },
  { id: "disable", icon: PowerOff, variant: "secondary" },
  { id: "delete", icon: Trash2, variant: "danger-soft" },
] as const;

export default function BulkBar({
  rows,
  selection,
  filtered,
  shown,
  run,
}: {
  rows: BulkRow[];
  selection: ModelSelection;
  filtered: boolean;
  shown?: readonly string[];
  run: (action: BulkAction, aliases: string[]) => Promise<ActionResult<BulkResult>>;
}) {
  const t = useTranslations("ModelBulk");
  const showError = useErrorToast();
  const barRef = useRef<HTMLDivElement>(null);
  const settled = useRef(false);
  const [busy, setBusy] = useState<BulkAction | null>(null);
  const [report, setReport] = useState<{ action: BulkAction; failed: BulkFailure[] } | null>(null);
  const [doomed, setDoomed] = useState<BulkRow[]>([]);
  const [dialogKey, setDialogKey] = useState(0);
  const [, start] = useTransition();
  const confirmState = useOverlayState();
  const { chosen, hidden, mark } = selection;
  const active = chosen.length > 0 || hidden > 0;
  const below = shown ? chosen.filter((row) => !shown.includes(row.alias)).length : 0;

  useEffect(() => {
    if (busy !== null || !settled.current) return;
    settled.current = false;
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused.matches(":disabled")) barRef.current?.focus();
  }, [busy]);

  function apply(action: BulkAction, targets: BulkRow[]) {
    const aliases = targets.map((row) => row.alias);
    setBusy(action);
    setReport(null);
    start(async () => {
      const result = await settleAction(() => run(action, aliases));
      settled.current = true;
      setBusy(null);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      if (action === "delete") selection.set(result.done, false);
      if (result.done.length) toast(t("result.done", { action, count: result.done.length }), { variant: "success" });
      if (result.failed.length) setReport({ action, failed: result.failed });
    });
  }

  function press(action: BulkAction, targets: BulkRow[]) {
    if (action !== "delete") {
      apply(action, targets);
      return;
    }
    setDoomed(targets);
    setDialogKey((key) => key + 1);
    confirmState.open();
  }

  return (
    <>
      {rows.length || active || report ? (
        <div
          ref={barRef}
          tabIndex={-1}
          role="group"
          aria-label={t("select.region")}
          className={active || report ? "sticky -top-4 z-20 space-y-2 bg-background outline-none sm:-top-6 lg:-top-8" : "outline-none"}
        >
          <Card>
            <Card.Content className="flex-row flex-wrap items-center gap-x-4 gap-y-2">
              {rows.length ? (
                <SelectBox
                  mark={mark}
                  onChange={(on) =>
                    selection.set(
                      rows.map((row) => row.alias),
                      on,
                    )
                  }
                >
                  <span className="text-sm">{t("select.all", { filtered: String(filtered), count: rows.length })}</span>
                </SelectBox>
              ) : null}
              <p role="status" className="text-sm font-medium text-foreground tabular-nums">
                {active ? t("select.count", { count: chosen.length }) : null}
              </p>
              {active ? (
                <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
                  {(chosen.length ? ACTIONS : []).map(({ id, icon: Icon, variant }) => {
                    const targets = targetsOf(id, chosen);
                    return (
                      <Button
                        key={id}
                        size="sm"
                        variant={variant}
                        isPending={busy === id}
                        isDisabled={!targets.length || targets.length > MAX_BULK_MODELS || (busy !== null && busy !== id)}
                        onPress={() => press(id, targets)}
                      >
                        {({ isPending }) => (
                          <>
                            {isPending ? <Spinner size="sm" color="current" /> : <Icon size={14} aria-hidden />}
                            {t("action", { action: id, count: targets.length })}
                          </>
                        )}
                      </Button>
                    );
                  })}
                  <Button size="sm" variant="ghost" isDisabled={busy !== null} onPress={selection.clear}>
                    <X size={14} aria-hidden />
                    {t("select.clear")}
                  </Button>
                </div>
              ) : null}
              {hidden ? <p className="w-full text-xs text-muted">{t("select.hidden", { count: hidden })}</p> : null}
              {below ? <p className="w-full text-xs text-muted">{t("select.below", { count: below })}</p> : null}
              {chosen.length > MAX_BULK_MODELS ? (
                <p className="w-full text-xs text-warning">{t("select.limit", { max: MAX_BULK_MODELS })}</p>
              ) : null}
            </Card.Content>
          </Card>
          {report ? <BulkReport {...report} onDismiss={() => setReport(null)} /> : null}
        </div>
      ) : null}
      {doomed.length ? <BulkDeleteDialog key={dialogKey} state={confirmState} rows={doomed} onConfirm={() => apply("delete", doomed)} /> : null}
    </>
  );
}
