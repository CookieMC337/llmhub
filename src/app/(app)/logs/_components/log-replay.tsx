import { useState } from "react";
import { Button } from "@heroui/react";
import { Play } from "lucide-react";
import { useTranslations } from "next-intl";
import { LoadError } from "@/components/console/page-status";
import SearchSelect from "@/components/console/search-select";
import { useRouter } from "@/i18n/routing";
import { useActionData } from "@/lib/hooks/use-action-data";
import { loadAliasesAction } from "../_action";

export default function LogReplay({ requestId, initialModel }: { requestId: string; initialModel: string }) {
  const t = useTranslations("Logs.detail");
  const tCommon = useTranslations("Common");
  const router = useRouter();
  const aliases = useActionData(loadAliasesAction);
  const [selected, setSelected] = useState(initialModel);
  const models = aliases.data?.models ?? [];
  const model = models.includes(selected) ? selected : "";
  return (
    <section className="space-y-3" aria-label={t("replayTitle")}>
      <h3 className="text-sm font-semibold">{t("replayTitle")}</h3>
      <p className="text-xs text-muted">{t("replayHint")}</p>
      <LoadError state={aliases} />
      <div className="flex flex-wrap items-end gap-3">
        <SearchSelect
          label={t("replayModel")}
          placeholder={aliases.pending ? tCommon("loading") : models.length === 0 ? t("replayNoModels") : t("replayPick")}
          items={models.map((alias) => ({ id: alias, label: alias }))}
          value={model}
          onChange={setSelected}
          isDisabled={!models.length}
          className="min-w-44 flex-1"
        />
        <Button
          isDisabled={!model}
          onPress={() => router.push(`/developer?${new URLSearchParams({ tab: "playground", replay: requestId, model })}`)}
        >
          <Play size={14} aria-hidden />
          {t("replay")}
        </Button>
      </div>
    </section>
  );
}
