import { useState } from "react";
import { Alert, Card, Chip, Label, Separator, Switch, Tabs } from "@heroui/react";
import { useTranslations } from "next-intl";
import type { RequestLogDetail, TranscriptEntry } from "@/types/logs";
import { PiiCode } from "../../_components/pii-placeholder";
import { TranscriptContent } from "./transcript-content";
import { WindowedList } from "./windowed-list";

function Entry({ entry, markdown }: { entry: TranscriptEntry; markdown: boolean }) {
  const t = useTranslations("Logs.detail");
  const heading =
    entry.kind === "tool_call"
      ? t("toolCall", { name: entry.name || "" })
      : entry.kind === "tool_result"
        ? t("toolResult")
        : entry.kind === "reasoning"
          ? t("reasoning")
          : null;
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <Chip size="sm" variant="soft" color={entry.role === "assistant" ? "accent" : "default"}>
          {t("role", { role: entry.role })}
        </Chip>
        {heading ? <span className="text-xs text-muted">{heading}</span> : null}
      </div>
      <TranscriptContent entry={entry} markdown={markdown} />
    </div>
  );
}

function Json({ value }: { value: unknown }) {
  const t = useTranslations("Logs.detail");
  if (value === null || value === undefined) return <p className="text-sm text-muted">{t("noJson")}</p>;
  return (
    <Card variant="secondary">
      <Card.Content>
        <PiiCode text={JSON.stringify(value, null, 2)} />
      </Card.Content>
    </Card>
  );
}

export default function LogContent({ detail }: { detail: RequestLogDetail }) {
  const t = useTranslations("Logs.detail");
  const [markdown, setMarkdown] = useState(true);
  if (!detail.canViewContent || !detail.content) {
    const message =
      !detail.canViewContent && detail.hasContent ? t("noPermission") : t("contentMissing", { reason: detail.contentSkip || "none" });
    return (
      <Alert status="default">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{message}</Alert.Description>
        </Alert.Content>
      </Alert>
    );
  }
  function entries(items: TranscriptEntry[], direction: "in" | "out") {
    return (
      <WindowedList
        className="space-y-4"
        items={items}
        itemKey={(_, index) => direction + "-" + index}
        estimatePx={96}
        render={(entry) => <Entry entry={entry} markdown={markdown} />}
      />
    );
  }

  const { input, output, request, response, truncated } = detail.content;
  return (
    <div className="space-y-3">
      {truncated ? (
        <Alert status="warning">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{t("truncated")}</Alert.Description>
          </Alert.Content>
        </Alert>
      ) : null}
      <Tabs aria-label={t("content")}>
        <Tabs.List aria-label={t("content")} className="w-fit">
          <Tabs.Tab id="conversation" className="w-auto">
            {t("conversation")}
          </Tabs.Tab>
          <Tabs.Tab id="request" className="w-auto">
            {t("requestJson")}
          </Tabs.Tab>
          <Tabs.Tab id="response" className="w-auto">
            {t("responseJson")}
          </Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel id="conversation" className="space-y-4 pt-4">
          {input.length || output.length ? (
            <>
              <Switch size="sm" isSelected={markdown} onChange={setMarkdown}>
                <Switch.Content>
                  <Switch.Control>
                    <Switch.Thumb />
                  </Switch.Control>
                  <Label>{t("markdown")}</Label>
                </Switch.Content>
              </Switch>
              {entries(input, "in")}
              {input.length && output.length ? <Separator /> : null}
              {entries(output, "out")}
            </>
          ) : (
            <p className="text-sm text-muted">{t("noText")}</p>
          )}
        </Tabs.Panel>
        <Tabs.Panel id="request" className="pt-4">
          <Json value={request} />
        </Tabs.Panel>
        <Tabs.Panel id="response" className="pt-4">
          <Json value={response} />
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
