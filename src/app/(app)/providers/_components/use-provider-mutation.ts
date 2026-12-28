import { useState, useTransition } from "react";
import { toast } from "@heroui/react";
import { useTranslations } from "next-intl";
import { useErrorToast } from "@/components/console/use-error-toast";
import { isActionFail, settleAction } from "@/lib/http/action-result";
import type { ActionLoader } from "@/types/actions";
import type { ProviderView } from "@/types/providers";
import { updateProviderAction } from "../_action";

export function useProviderMutation() {
  const t = useTranslations("Providers");
  const showError = useErrorToast();
  const [pending, setPending] = useState<string[]>([]);
  const [, start] = useTransition();

  function run<T>(id: string, action: ActionLoader<T>, apply: (result: T) => void) {
    if (pending.includes(id)) return;
    setPending((current) => [...current, id]);
    start(async () => {
      const result = await settleAction(action);
      setPending((current) => current.filter((value) => value !== id));
      if (isActionFail(result)) showError(result.error);
      else apply(result);
    });
  }

  function setEnabled(id: string, enabled: boolean, onSaved: (provider: ProviderView) => void) {
    run(
      id,
      () => updateProviderAction({ id, name: "", baseUrl: "", apiKey: "", enabled }),
      ({ provider }) => {
        onSaved(provider);
        toast(t("toasts.enabled", { enabled: String(provider.enabled), name: provider.name }), { variant: "success" });
      },
    );
  }

  return { run, setEnabled, isPending: (id: string) => pending.includes(id), hasPending: pending.length > 0 };
}
