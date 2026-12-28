import type { ReactNode } from "react";
import { Card, Chip, Disclosure } from "@heroui/react";
import { Brain, ScrollText, Wrench, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import type { TranscriptEntry } from "@/types/logs";
import { agentIcon } from "./session-cells";
import { fromUser } from "./session-transcript";
import { TranscriptContent } from "./transcript-content";

export const PREVIEW_CHARS = 80;

export function MessageDisclosure({
  icon: Icon,
  label,
  chip,
  preview,
  children,
}: {
  icon: LucideIcon;
  label: string;
  chip?: string;
  preview?: string;
  children: ReactNode;
}) {
  return (
    <Card variant="tertiary" className="gap-0 px-3 py-2">
      <Disclosure>
        <Disclosure.Heading>
          <Disclosure.Trigger className="flex w-full min-w-0 items-center gap-2 text-left text-xs text-muted">
            <Icon size={14} aria-hidden className="shrink-0" />
            <span className="shrink-0 font-medium text-foreground">{label}</span>
            {chip ? (
              <Chip size="sm" variant="soft" className="max-w-48 truncate font-mono">
                {chip}
              </Chip>
            ) : null}
            {preview ? <span className="min-w-0 flex-1 truncate font-mono">{preview}</span> : <span className="flex-1" />}
            <Disclosure.Indicator />
          </Disclosure.Trigger>
        </Disclosure.Heading>
        <Disclosure.Content>
          <Disclosure.Body className="pt-2">{children}</Disclosure.Body>
        </Disclosure.Content>
      </Disclosure>
    </Card>
  );
}

function MessageBody({ entry }: { entry: TranscriptEntry }) {
  const t = useTranslations("Logs.detail");
  const tChat = useTranslations("Logs.chat");
  const body = <TranscriptContent entry={entry} />;
  if (entry.kind === "media") return body;
  if (entry.kind === "tool_call") {
    return (
      <MessageDisclosure icon={Wrench} label={tChat("toolCall")} chip={entry.name}>
        {body}
      </MessageDisclosure>
    );
  }
  if (entry.kind === "tool_result" || entry.kind === "reasoning") {
    const reasoning = entry.kind === "reasoning";
    return (
      <MessageDisclosure
        icon={reasoning ? Brain : ScrollText}
        label={reasoning ? t("reasoning") : t("toolResult")}
        preview={entry.text.slice(0, PREVIEW_CHARS).replace(/\s+/g, " ")}
      >
        {body}
      </MessageDisclosure>
    );
  }
  return (
    <Card variant={entry.role === "assistant" ? "default" : "secondary"} className="w-fit max-w-full gap-0 px-4 py-3">
      {body}
    </Card>
  );
}

export default function SessionMessage({ entry, avatar, agent }: { entry: TranscriptEntry; avatar: boolean; agent: string }) {
  if (fromUser(entry)) {
    return (
      <div className="flex justify-end">
        <div className="min-w-0 max-w-[85%] space-y-2">
          <MessageBody entry={entry} />
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-3">
      <div className="w-7 shrink-0">{avatar ? <IconTile icon={agentIcon(agent)} tone="accent" size="sm" /> : null}</div>
      <div className="min-w-0 flex-1 space-y-2">
        <MessageBody entry={entry} />
      </div>
    </div>
  );
}
