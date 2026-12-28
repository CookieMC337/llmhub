import { Alert, Description, Input, Label, TextField } from "@heroui/react";
import { FolderKanban, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import SearchSelect from "@/components/console/search-select";
import type { KeyBindingKind } from "@/types/keys";
import { placeOf } from "./key-binding";
import KeyChoiceCards from "./key-choice-cards";
import type { KeyOptionProps } from "./key-field-props";

const KINDS: { id: KeyBindingKind; icon: LucideIcon }[] = [
  { id: "project", icon: FolderKanban },
  { id: "member", icon: UserRound },
  { id: "internal", icon: ShieldCheck },
];

export function KeyNameField({ value, onChange, isDisabled }: { value: string; onChange: (value: string) => void; isDisabled: boolean }) {
  const t = useTranslations("Keys");
  return (
    <TextField fullWidth isRequired autoFocus value={value} onChange={onChange} isDisabled={isDisabled} maxLength={80}>
      <Label>{t("fields.alias")}</Label>
      <Input placeholder={t("fields.aliasPlaceholder")} />
      <Description>{t("fields.aliasHint")}</Description>
    </TextField>
  );
}

export function BindingFields({ draft, options, canBind, isDisabled, onChange }: KeyOptionProps & { canBind: boolean }) {
  const t = useTranslations("Keys");
  const scope = options.companyId ? "company" : "platform";
  const targets = draft.kind === "project" ? options.projects : options.members;
  const targetId = draft.kind === "project" ? draft.projectId : draft.memberId;

  if (!canBind) {
    return (
      <Alert status="accent">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Title>{t("binding.kind", { kind: "internal" })}</Alert.Title>
          <Alert.Description>{t("binding.locked")}</Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }

  return (
    <div className="space-y-4">
      <KeyChoiceCards
        label={t("fields.binding")}
        options={KINDS}
        value={draft.kind}
        title={(kind) => t("binding.kind", { kind })}
        hint={(kind) => t("binding.short", { kind })}
        description={t("binding.hint", { kind: draft.kind, scope })}
        isDisabled={isDisabled}
        onChange={(kind) => onChange({ kind })}
      />
      {draft.kind === "internal" ? null : (
        <SearchSelect
          isRequired
          label={t("binding.kind", { kind: draft.kind })}
          placeholder={t("binding.pick", { kind: draft.kind })}
          items={targets.map((target) => {
            const place = placeOf(options, target.orgId, target.teamId);
            return {
              id: target.id,
              label: target.alias,
              detail: t("binding.place", { org: place.org, team: place.team, hasTeam: place.team ? "yes" : "no" }),
            };
          })}
          value={targetId}
          onChange={(next) => onChange(draft.kind === "project" ? { projectId: next } : { memberId: next })}
          isDisabled={isDisabled || targets.length === 0}
          description={targets.length ? t("binding.targetHint", { kind: draft.kind }) : t("binding.empty", { kind: draft.kind })}
        />
      )}
    </div>
  );
}
