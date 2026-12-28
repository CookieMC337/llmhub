import { Card } from "@heroui/react";
import { UserCheck, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import MultiPicker from "@/components/console/multi-picker";
import { Link } from "@/i18n/routing";
import { draftAccountsValid } from "@/lib/keys/draft";
import type { PickerItem } from "@/types/console";
import type { KeyDraft, KeyOptions } from "@/types/keys";
import KeyChoiceCards from "./key-choice-cards";
import type { KeyOptionProps } from "./key-field-props";

const ACCOUNT_MODES = [
  { id: "all", icon: Users },
  { id: "some", icon: UserCheck },
] as const;

export function showsAccountFields(draft: Pick<KeyDraft, "accountIds">, options: Pick<KeyOptions, "accounts" | "canAccounts">) {
  return options.canAccounts && (options.accounts.length > 0 || draft.accountIds.length > 0);
}

export function useAccountItems(options: Pick<KeyOptions, "accounts">, selected: string[]): PickerItem[] {
  const t = useTranslations("Keys");
  const tProviders = useTranslations("Providers");
  const known = new Set(options.accounts.map((account) => account.id));
  return [
    ...options.accounts.map((account) => ({
      id: account.id,
      label: account.name || account.account || tProviders("kindShort", { kind: account.kind }),
      detail: [tProviders("kindShort", { kind: account.kind }), account.account].filter(Boolean).join(" · "),
    })),
    ...selected.filter((id) => !known.has(id)).map((id) => ({ id, label: t("accounts.removed") })),
  ];
}

export function AccountAccessFields({ draft, options, isDisabled, onChange }: KeyOptionProps) {
  const t = useTranslations("Keys");
  const items = useAccountItems(options, draft.accountIds);
  const mode = draft.accountsRestricted ? "some" : "all";

  return (
    <div className="space-y-4">
      <KeyChoiceCards
        label={t("fields.accounts")}
        options={ACCOUNT_MODES}
        value={mode}
        title={(id) => t("accountMode.title", { mode: id })}
        hint={(id) => t("accountMode.hint", { mode: id })}
        isDisabled={isDisabled}
        onChange={(next) => onChange({ accountsRestricted: next === "some" })}
      />
      {draft.accountsRestricted ? (
        <MultiPicker
          label={t("fields.accountList")}
          description={t.rich("fields.accountListHint", {
            link: (chunks) => (
              <Link href="/providers?tab=subscriptions" className="text-accent">
                {chunks}
              </Link>
            ),
          })}
          placeholder={t("fields.accountListPlaceholder")}
          searchLabel={t("fields.search")}
          emptyLabel={t("fields.noResults")}
          items={items}
          selected={draft.accountIds}
          onChange={(accountIds) => onChange({ accountIds })}
          isDisabled={isDisabled}
        />
      ) : null}
      {!draftAccountsValid(draft) ? (
        <Card variant="secondary">
          <Card.Content>
            <p className="text-sm text-muted">{t("accounts.pick")}</p>
          </Card.Content>
        </Card>
      ) : null}
    </div>
  );
}
