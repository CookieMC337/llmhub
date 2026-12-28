"use client";

import { useRef } from "react";
import { Button, Card, Description, FieldError, Label, TextArea, TextField, toast } from "@heroui/react";
import { FileKey, X } from "lucide-react";
import { useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { parseJsonOrNull } from "@/lib/utils/json";

export const MAX_KEY_CHARS = 16_384;

type KeySummary = { kind: "account" | "certificate" | "key"; account: string };

export function keySummary(field: string, value: string): KeySummary | null {
  const text = value.trim();
  if (!text) return null;
  if (field === "serviceAccountKey") {
    const json = parseJsonOrNull(text);
    if (!json || typeof json !== "object" || Array.isArray(json)) return null;
    const record = json as Record<string, unknown>;
    const email = typeof record.client_email === "string" ? record.client_email : "";
    return email && typeof record.private_key === "string" ? { kind: "account", account: email } : null;
  }
  if (!/-----BEGIN (?:RSA )?PRIVATE KEY-----/.test(text)) return null;
  return { kind: /-----BEGIN CERTIFICATE-----/.test(text) ? "certificate" : "key", account: "" };
}

export default function ConnectionKeyField({
  field,
  provider,
  value,
  keepsStored,
  isDisabled,
  onChange,
}: {
  field: string;
  provider: string;
  value: string;
  keepsStored: boolean;
  isDisabled: boolean;
  onChange: (value: string) => void;
}) {
  const t = useTranslations("KnowledgeSync");
  const picker = useRef<HTMLInputElement>(null);
  const summary = keySummary(field, value);
  const tooLarge = value.length > MAX_KEY_CHARS;
  const invalid = Boolean(value.trim()) && !summary;

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_KEY_CHARS) {
      toast.danger(t("form.keyTooLarge"));
      return;
    }
    onChange(await file.text().catch(() => ""));
  }

  const upload = (
    <>
      <input
        ref={picker}
        type="file"
        accept={field === "serviceAccountKey" ? ".json,application/json" : ".pem,.key,.crt,.cer,application/x-pem-file"}
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        onChange={(event) => {
          void readFile(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }}
      />
      <Button size="sm" variant="secondary" isDisabled={isDisabled} onPress={() => picker.current?.click()}>
        <FileKey size={14} aria-hidden />
        {t("form.keyUpload")}
      </Button>
    </>
  );

  if (summary && !tooLarge) {
    return (
      <div className="space-y-2">
        <Label>{t("form.field", { field })}</Label>
        <Card variant="secondary" className="flex-row flex-wrap items-center">
          <IconTile icon={FileKey} tone="success" />
          <p className="min-w-0 flex-1 text-sm break-words text-foreground">
            {t("form.keyRecognized", { kind: summary.kind, account: summary.account })}
          </p>
          <Button size="sm" variant="ghost" isDisabled={isDisabled} onPress={() => onChange("")}>
            <X size={14} aria-hidden />
            {t("form.keyClear")}
          </Button>
        </Card>
        <p className="text-xs text-muted">{t("form.fieldHint", { field, provider, mode: "" })}</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <TextField fullWidth value={value} onChange={onChange} isDisabled={isDisabled} isInvalid={invalid || tooLarge}>
        <Label>{t("form.field", { field })}</Label>
        <TextArea
          rows={3}
          spellCheck={false}
          autoComplete="off"
          className="font-mono text-xs"
          placeholder={keepsStored ? t("form.keyKeep") : t("form.keyPaste")}
        />
        <Description>{t("form.fieldHint", { field, provider, mode: "" })}</Description>
        <FieldError>{tooLarge ? t("form.keyTooLarge") : t("form.keyUnrecognized")}</FieldError>
      </TextField>
      <div className="flex flex-wrap gap-2">{upload}</div>
    </div>
  );
}
