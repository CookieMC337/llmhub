import type { KeyDraft, KeyOptions } from "@/types/keys";

export type KeyFieldProps = {
  draft: KeyDraft;
  isDisabled: boolean;
  onChange: (patch: Partial<KeyDraft>) => void;
};

export type KeyOptionProps = KeyFieldProps & { options: KeyOptions };
