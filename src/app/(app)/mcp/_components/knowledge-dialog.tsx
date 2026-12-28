"use client";

import { useState, useTransition } from "react";
import { Alert, Card, Chip, Description, Input, Label, NumberField, Switch, TextField, toast, type useOverlayState } from "@heroui/react";
import { LibraryBig, Wrench } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import ChoiceCards from "@/components/console/choice-cards";
import FormDialog from "@/components/console/form-dialog";
import IconTile from "@/components/console/icon-tile";
import MultiPicker from "@/components/console/multi-picker";
import { useErrorToast } from "@/components/console/use-error-toast";
import { formats } from "@/i18n/formats";
import { isActionFail } from "@/lib/http/action-result";
import { knowledgeToolNames } from "@/lib/mcp/knowledge-tool-names";
import { DEFAULT_KNOWLEDGE_RESULTS, MAX_KNOWLEDGE_RESULTS, MAX_KNOWLEDGE_SERVER_STORES } from "@/schemas/mcp";
import type { McpAccessLevel, McpKnowledgeStoreChoice, McpServerView } from "@/types/mcp";
import { createKnowledgeMcpServerAction, updateKnowledgeMcpServerAction } from "../_action";
import { DefaultAccessSelect } from "./access-fields";

type Coverage = "all" | "selected";

export default function KnowledgeDialog({
  state,
  editing,
  stores,
  onSaved,
}: {
  state: ReturnType<typeof useOverlayState>;
  editing: McpServerView | null;
  stores: McpKnowledgeStoreChoice[];
  onSaved: (server: McpServerView) => void;
}) {
  const t = useTranslations("Mcp");
  const format = useFormatter();
  const showError = useErrorToast();
  const known = new Map(stores.map((store) => [store.id, store]));
  const [name, setName] = useState(editing?.name ?? "knowledge");
  const [description, setDescription] = useState(editing?.description ?? "");
  const [coverage, setCoverage] = useState<Coverage>(editing?.knowledge && !editing.knowledge.allStores ? "selected" : "all");
  const [selected, setSelected] = useState<string[]>(() => (editing?.knowledge?.storeIds ?? []).filter((id) => known.has(id)));
  const [maxResults, setMaxResults] = useState(editing?.knowledge?.maxResults ?? DEFAULT_KNOWLEDGE_RESULTS);
  const [allowRead, setAllowRead] = useState(editing?.knowledge?.allowRead ?? true);
  const [defaultAccess, setDefaultAccess] = useState<McpAccessLevel>(editing?.defaultAccess ?? "none");
  const [pending, start] = useTransition();
  const mode = editing ? "edit" : "add";
  const tools = knowledgeToolNames(allowRead);
  const dropped = (editing?.knowledge?.storeIds.length ?? 0) - (editing?.knowledge?.storeIds ?? []).filter((id) => known.has(id)).length;
  const companies = new Set(selected.map((id) => known.get(id)?.orgName ?? ""));
  const items = stores.map((store) => ({
    id: store.id,
    label: store.name || store.id,
    detail: t("knowledge.storeDetail", { scope: store.scope, company: store.orgName || "-" }),
  }));
  const ready = Boolean(name.trim()) && (coverage === "all" || selected.length > 0);

  function save(close: () => void) {
    start(async () => {
      const input = {
        name: name.trim(),
        description: description.trim(),
        allStores: coverage === "all",
        storeIds: coverage === "all" ? [] : selected,
        maxResults,
        allowRead,
        defaultAccess,
        enabled: editing?.enabled ?? true,
      };
      const result = editing ? await updateKnowledgeMcpServerAction({ id: editing.id, ...input }) : await createKnowledgeMcpServerAction(input);
      if (isActionFail(result)) {
        showError(result.error);
        return;
      }
      onSaved(result.server);
      toast(t("form.saved", { mode }), { variant: "success" });
      close();
    });
  }

  return (
    <FormDialog
      state={state}
      size="lg"
      icon={LibraryBig}
      title={t("knowledge.title", { mode, name: editing?.name ?? "" })}
      description={t("knowledge.description")}
      submitLabel={t("form.submit", { mode })}
      pending={pending}
      isSubmitDisabled={!ready}
      onSubmit={save}
    >
      <TextField fullWidth isRequired value={name} onChange={setName} isDisabled={pending}>
        <Label>{t("form.name")}</Label>
        <Input />
        <Description>{t("knowledge.nameHint")}</Description>
      </TextField>
      <TextField fullWidth value={description} onChange={setDescription} isDisabled={pending}>
        <Label>{t("form.descriptionField")}</Label>
        <Input placeholder={t("knowledge.descriptionPlaceholder")} />
      </TextField>
      <ChoiceCards
        label={t("knowledge.coverage")}
        value={coverage}
        columns={2}
        onChange={setCoverage}
        isDisabled={pending}
        options={[
          { id: "all", label: t("knowledge.coverageChoice", { coverage: "all" }), hint: t("knowledge.coverageHint", { coverage: "all" }) },
          {
            id: "selected",
            label: t("knowledge.coverageChoice", { coverage: "selected" }),
            hint: t("knowledge.coverageHint", { coverage: "selected" }),
          },
        ]}
      />
      {coverage === "selected" ? (
        stores.length ? (
          <MultiPicker
            label={t("knowledge.stores")}
            description={t("knowledge.storesHint", { max: MAX_KNOWLEDGE_SERVER_STORES })}
            placeholder={t("knowledge.storesPlaceholder")}
            searchLabel={t("knowledge.storesSearch")}
            emptyLabel={t("knowledge.storesEmpty")}
            items={items}
            selected={selected}
            onChange={(ids) => setSelected(ids.slice(0, MAX_KNOWLEDGE_SERVER_STORES))}
            isDisabled={pending}
          />
        ) : (
          <Alert status="warning">
            <Alert.Indicator />
            <Alert.Content className="min-w-0">
              <Alert.Description>{t("knowledge.noStores")}</Alert.Description>
            </Alert.Content>
          </Alert>
        )
      ) : null}
      {coverage === "selected" && dropped > 0 ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content className="min-w-0">
            <Alert.Description>{t("knowledge.dropped", { count: dropped })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      {coverage === "all" || companies.size > 1 ? (
        <Alert status="accent">
          <Alert.Indicator />
          <Alert.Content className="min-w-0">
            <Alert.Description>{t("knowledge.isolation", { coverage })}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          fullWidth
          value={maxResults}
          onChange={(value) => setMaxResults(Number.isFinite(value) ? value : DEFAULT_KNOWLEDGE_RESULTS)}
          minValue={1}
          maxValue={MAX_KNOWLEDGE_RESULTS}
          step={1}
          formatOptions={formats.number.integer}
          isDisabled={pending}
        >
          <Label>{t("knowledge.maxResults")}</Label>
          <NumberField.Group>
            <NumberField.DecrementButton />
            <NumberField.Input />
            <NumberField.IncrementButton />
          </NumberField.Group>
          <Description>{t("knowledge.maxResultsHint", { max: MAX_KNOWLEDGE_RESULTS })}</Description>
        </NumberField>
        <Switch isSelected={allowRead} onChange={setAllowRead} isDisabled={pending} className="self-start pt-6">
          <Switch.Content>
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="flex min-w-0 flex-col">
              <Label>{t("knowledge.allowRead")}</Label>
              <Description>{t("knowledge.allowReadHint")}</Description>
            </span>
          </Switch.Content>
        </Switch>
      </div>
      <Card variant="secondary" className="flex-row items-start p-3">
        <IconTile icon={Wrench} tone="neutral" size="sm" />
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-medium text-foreground">{t("knowledge.tools", { count: tools.length })}</p>
          <div className="flex flex-wrap gap-1.5">
            {tools.map((tool) => (
              <Chip key={tool} size="sm" variant="soft">
                <span className="font-mono">{tool}</span>
              </Chip>
            ))}
          </div>
        </div>
      </Card>
      <div className="space-y-2">
        <DefaultAccessSelect value={defaultAccess} onChange={setDefaultAccess} isDisabled={pending} />
        <p className="text-sm text-muted" aria-live="polite">
          {t("knowledge.everyone", {
            access: defaultAccess,
            tools: format.list(tools, { type: "conjunction" }),
          })}
        </p>
      </div>
    </FormDialog>
  );
}
