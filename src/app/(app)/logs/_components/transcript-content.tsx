import { splitPiiPlaceholders } from "@/lib/gateway/safety/pii";
import type { TranscriptEntry } from "@/types/logs";
import Markdown from "../../_components/markdown";
import { PiiCode, PiiPlaceholder } from "../../_components/pii-placeholder";
import AttachmentTile from "./attachment-tile";

export function PiiText({ text }: { text: string }) {
  return (
    <p className="text-sm break-words whitespace-pre-wrap">
      {splitPiiPlaceholders(text).map((part, index) =>
        part.entity ? (
          <PiiPlaceholder key={index} token={part.text} entity={part.entity} number={part.number} />
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </p>
  );
}

export function TranscriptContent({ entry, markdown = true }: { entry: TranscriptEntry; markdown?: boolean }) {
  if (entry.kind === "media") return <AttachmentTile entry={entry} />;
  if (entry.kind === "tool_call" || entry.kind === "tool_result") return <PiiCode text={entry.text} />;
  const reasoning = entry.kind === "reasoning";
  if (markdown) return <Markdown text={entry.text} pii muted={reasoning} />;
  const text = <PiiText text={entry.text} />;
  return reasoning ? <div className="text-muted">{text}</div> : text;
}
