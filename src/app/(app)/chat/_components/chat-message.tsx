"use client";

import { memo, useState, type KeyboardEvent } from "react";
import { Alert, Button, Card, TextArea, TextField } from "@heroui/react";
import { PencilLine, RotateCcw, Square } from "lucide-react";
import { useTranslations } from "next-intl";
import BrandMark from "@/components/brand/brand-mark";
import CopyButton from "@/components/console/copy-button";
import type { ChatMessage } from "@/types/chat";
import AttachmentChip from "./attachment-chip";
import CitationList from "./citation-list";
import ImageGallery from "./image-gallery";
import MessageMarkdown from "./message-markdown";
import ReasoningBlock from "./reasoning-block";
import ToolCard from "./tool-card";
import UsageFooter from "./usage-footer";
import { chatErrorText, type SendErrorCode } from "./chat-view";
import { answerText, cutOffToolCall, editorRows, isLongText, messageBlocks, streamStage, userContent, type ThreadBlock } from "./thread-view";

type AttachmentHref = (id: string, variant?: "thumb") => string;

type ChatMessageProps = {
  message: ChatMessage;
  streaming: boolean;
  canAct: boolean;
  isLast: boolean;
  attachmentHref: AttachmentHref;
  modelLabel?: (model: string) => string;
  onRetry: (assistantMessageId: string) => void;
  onEdit: (userMessageId: string, text: string) => void;
};

const FAULT_CODES: readonly SendErrorCode[] = ["UPSTREAM_ERROR", "INTERNAL_ERROR", "other"];

const ACTIONS_CLASS =
  "flex items-center gap-0.5 motion-safe:transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100";

function actionsClass(reveal: boolean): string {
  return reveal ? "flex items-center gap-0.5" : ACTIONS_CLASS;
}

function UserEditor({
  initial,
  canAct,
  onCancel,
  onSubmit,
}: {
  initial: string;
  canAct: boolean;
  onCancel: () => void;
  onSubmit: (text: string) => void;
}) {
  const t = useTranslations("ChatThread.actions");
  const [draft, setDraft] = useState(initial);
  const ready = canAct && draft.trim().length > 0;
  const submit = () => {
    if (ready) onSubmit(draft.trim());
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel();
    } else if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };
  return (
    <Card variant="secondary" className="w-full p-3">
      <TextField aria-label={t("editLabel")} value={draft} onChange={setDraft} autoFocus fullWidth>
        <TextArea rows={editorRows(draft)} fullWidth onKeyDown={onKeyDown} />
      </TextField>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">{t("editHint")}</p>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="tertiary" onPress={onCancel}>
            {t("cancel")}
          </Button>
          <Button size="sm" isDisabled={!ready} onPress={submit}>
            {t("send")}
          </Button>
        </div>
      </div>
    </Card>
  );
}

function UserMessage({ message, canAct, isLast, attachmentHref, onEdit }: Omit<ChatMessageProps, "streaming" | "onRetry" | "modelLabel">) {
  const t = useTranslations("ChatThread.actions");
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const { text, images, documents } = userContent(message.parts);
  const long = isLongText(text);

  return (
    <div className="group relative flex flex-col items-end gap-2">
      {images.length ? <ImageGallery compact items={images} attachmentHref={attachmentHref} /> : null}
      {documents.length ? (
        <div className="flex max-w-full flex-wrap justify-end gap-2">
          {documents.map((attachment) => (
            <AttachmentChip key={attachment.id} attachment={attachment} href={attachmentHref(attachment.id)} thumbHref={null} />
          ))}
        </div>
      ) : null}
      {editing ? (
        <UserEditor
          initial={text}
          canAct={canAct}
          onCancel={() => setEditing(false)}
          onSubmit={(next) => {
            setEditing(false);
            onEdit(message.id, next);
          }}
        />
      ) : text ? (
        <div className="flex max-w-[85%] min-w-0 flex-col items-end gap-1">
          <div
            dir="auto"
            className={`max-w-full rounded-2xl bg-default px-4 py-2.5 text-base leading-7 break-words whitespace-pre-wrap text-foreground ${long && !expanded ? "line-clamp-12" : ""}`}
          >
            {text}
          </div>
          {long ? (
            <Button size="sm" variant="ghost" onPress={() => setExpanded((value) => !value)}>
              {expanded ? t("showLess") : t("showMore")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {!editing && text ? (
        <div className={`absolute top-full right-0 ${actionsClass(isLast)}`}>
          <CopyButton text={text} label={t("copyMessage")} />
          {canAct ? (
            <Button isIconOnly size="sm" variant="ghost" aria-label={t("edit")} onPress={() => setEditing(true)}>
              <PencilLine size={14} aria-hidden />
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Block({
  block,
  live,
  cutOffCall,
  attachmentHref,
}: {
  block: ThreadBlock;
  live: boolean;
  cutOffCall: string | null;
  attachmentHref: AttachmentHref;
}) {
  if (block.kind === "text") return <MessageMarkdown text={block.text} streaming={live} />;
  if (block.kind === "reasoning") return <ReasoningBlock part={block.part} live={live} />;
  if (block.kind === "tool") return <ToolCard part={block.part} stopped={block.part.callId === cutOffCall} />;
  if (block.kind === "images") return <ImageGallery items={block.items} attachmentHref={attachmentHref} />;
  return (
    <div className="flex flex-wrap gap-2">
      {block.files.map((attachment) => (
        <AttachmentChip
          key={attachment.id}
          attachment={attachment}
          href={attachmentHref(attachment.id)}
          thumbHref={attachment.kind === "image" ? attachmentHref(attachment.id, "thumb") : null}
        />
      ))}
    </div>
  );
}

function Pending() {
  return (
    <span className="flex h-7 items-center gap-1" aria-hidden>
      <span className="size-1.5 rounded-full bg-accent motion-safe:animate-pulse" />
      <span className="size-1.5 rounded-full bg-accent/70 motion-safe:animate-pulse motion-safe:[animation-delay:200ms]" />
      <span className="size-1.5 rounded-full bg-accent/40 motion-safe:animate-pulse motion-safe:[animation-delay:400ms]" />
    </span>
  );
}

function Ending({ message, canRetry, onRetry }: { message: ChatMessage; canRetry: boolean; onRetry: () => void }) {
  const t = useTranslations("ChatThread");
  const tErrors = useTranslations("Chat.errors");
  const finish = message.finish;
  if (finish === "stopped") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted">
        <Square size={14} aria-hidden />
        {t("ending", { finish })}
      </p>
    );
  }
  if (finish !== "error" && finish !== "length" && finish !== "tool_limit") return null;
  const failed = finish === "error";
  const problem = chatErrorText(message.error?.code, "answer");
  const fault = failed && FAULT_CODES.includes(problem.code);
  const retry = (className: string) =>
    canRetry ? (
      <Button size="sm" variant={fault ? "danger-soft" : "secondary"} onPress={onRetry} className={className}>
        <RotateCcw size={14} aria-hidden />
        {t("error.retry")}
      </Button>
    ) : null;
  return (
    <Alert status={fault ? "danger" : "warning"}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{failed ? tErrors("title", problem) : t("ending", { finish })}</Alert.Title>
        <Alert.Description>{failed ? tErrors("hint", problem) : t("endingHint", { finish })}</Alert.Description>
        {retry("mt-2 self-start sm:hidden")}
      </Alert.Content>
      {retry("max-sm:hidden")}
    </Alert>
  );
}

function AssistantMessage({ message, streaming, canAct, isLast, attachmentHref, modelLabel, onRetry }: Omit<ChatMessageProps, "onEdit">) {
  const t = useTranslations("ChatThread");
  const model = message.model ? (modelLabel?.(message.model) ?? message.model) : t("assistant");
  const { blocks, citations } = messageBlocks(message.parts);
  const copy = answerText(message.parts);
  const lastIndex = message.parts.length - 1;
  const cutOffCall = cutOffToolCall(message);
  const canRetry = canAct && isLast;
  const retry = () => onRetry(message.id);

  return (
    <article className="group flex min-w-0 flex-col gap-3" aria-busy={streaming}>
      <header className="flex min-w-0 items-center gap-2.5">
        <BrandMark size="sm" />
        <span className="min-w-0 truncate text-sm font-medium text-foreground">{model}</span>
        {streaming ? (
          <span className="shrink-0 text-xs text-muted motion-safe:animate-pulse">{t("stage", { stage: streamStage(message.parts) })}</span>
        ) : null}
      </header>
      {blocks.length || streaming ? (
        <div className="flex min-w-0 flex-col gap-4">
          {blocks.map((block) => (
            <Block
              key={block.key}
              block={block}
              live={streaming && "partIndex" in block && block.partIndex === lastIndex}
              cutOffCall={cutOffCall}
              attachmentHref={attachmentHref}
            />
          ))}
          {streaming && streamStage(message.parts) === "thinking" ? <Pending /> : null}
        </div>
      ) : null}
      <CitationList citations={citations} />
      {streaming ? null : <Ending message={message} canRetry={canRetry} onRetry={retry} />}
      {streaming ? null : (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <div className={actionsClass(isLast)}>
            {copy ? <CopyButton text={copy} label={t("actions.copyAnswer")} /> : null}
            {canRetry && message.finish !== "error" ? (
              <Button isIconOnly size="sm" variant="ghost" aria-label={t("actions.retry")} onPress={retry}>
                <RotateCcw size={14} aria-hidden />
              </Button>
            ) : null}
          </div>
          <UsageFooter model={null} usage={message.usage} />
        </div>
      )}
    </article>
  );
}

function ChatMessageView(props: ChatMessageProps) {
  if (props.message.role === "user") {
    return (
      <UserMessage
        message={props.message}
        canAct={props.canAct}
        isLast={props.isLast}
        attachmentHref={props.attachmentHref}
        onEdit={props.onEdit}
      />
    );
  }
  return <AssistantMessage {...props} />;
}

export default memo(
  ChatMessageView,
  (before, after) =>
    before.message === after.message &&
    before.streaming === after.streaming &&
    before.canAct === after.canAct &&
    before.isLast === after.isLast &&
    before.modelLabel === after.modelLabel,
);
