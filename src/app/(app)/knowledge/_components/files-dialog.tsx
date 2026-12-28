"use client";

import { useRef, useState } from "react";
import { Button, Card, Chip, Modal, Separator, Spinner, type useOverlayState } from "@heroui/react";
import { FileUp, Upload } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import IconTile from "@/components/console/icon-tile";
import { formatBytes } from "@/lib/utils/bytes";
import type { KnowledgeDocumentView, KnowledgeFolderView } from "@/types/knowledge";
import type { UploadItem, UploadStatus, VectorStoreView } from "@/types/rag";
import FolderPicker from "./folder-picker";

const ACCEPT = [
  ".epub",
  ".pdf",
  ".docx",
  ".pptx",
  ".xlsx",
  ".txt",
  ".md",
  ".markdown",
  ".mdx",
  ".rst",
  ".adoc",
  ".tex",
  ".log",
  ".csv",
  ".tsv",
  ".json",
  ".jsonl",
  ".ndjson",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".xml",
  ".rtf",
  ".html",
  ".htm",
  ".xhtml",
  ".c",
  ".h",
  ".cc",
  ".cpp",
  ".hpp",
  ".cs",
  ".go",
  ".java",
  ".kt",
  ".kts",
  ".scala",
  ".swift",
  ".rs",
  ".rb",
  ".php",
  ".py",
  ".r",
  ".lua",
  ".pl",
  ".sh",
  ".bash",
  ".ps1",
  ".sql",
  ".graphql",
  ".proto",
  ".js",
  ".mjs",
  ".cjs",
  ".jsx",
  ".ts",
  ".mts",
  ".cts",
  ".tsx",
  ".vue",
  ".svelte",
  ".css",
  ".scss",
  ".less",
  ".dart",
  ".ex",
  ".exs",
  ".hs",
  ".clj",
  ".tf",
  ".hcl",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".tif",
  ".tiff",
  ".bmp",
  ".avif",
].join(",");

const SHOWN_TYPES = ["epub", "pdf", "docx", "txt", "html", "md"] as const;

const UPLOAD_COLOR = {
  pending: "accent",
  done: "success",
  failed: "danger",
} as const satisfies Record<UploadStatus, "accent" | "success" | "danger">;

function problemCode(body: unknown): string {
  const code = body && typeof body === "object" ? (body as { code?: unknown }).code : undefined;
  return typeof code === "string" && code ? code : "REQUEST_FAILED";
}

export default function FilesDialog({
  state,
  store,
  folders,
  folderId,
  maxUploadBytes,
  onUploaded,
}: {
  state: ReturnType<typeof useOverlayState>;
  store: VectorStoreView;
  folders: KnowledgeFolderView[];
  folderId: string | null;
  maxUploadBytes: number;
  onUploaded: (result: { store: VectorStoreView; document: KnowledgeDocumentView }) => void;
}) {
  const t = useTranslations("Knowledge");
  const tCommon = useTranslations("Common");
  const format = useFormatter();
  const [target, setTarget] = useState<string | null>(folderId);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const limit = formatBytes(format, maxUploadBytes);
  const uploading = uploads.some((item) => item.status === "pending");
  const needsOcr = !store.ocrModel;

  function mark(key: string, status: UploadStatus, error: string) {
    setUploads((current) => current.map((item) => (item.key === key ? { ...item, status, error } : item)));
  }

  async function uploadOne(key: string, file: File, folder: string | null) {
    if (file.size > maxUploadBytes) {
      mark(key, "failed", "TOO_LARGE");
      return;
    }
    const body = new FormData();
    body.append("file", file);
    if (folder) body.append("folderId", folder);
    try {
      const res = await fetch(`/internal-api/knowledge/${encodeURIComponent(store.id)}/files`, {
        method: "POST",
        body,
      });
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        mark(key, "failed", problemCode(json));
        return;
      }
      onUploaded(json as { store: VectorStoreView; document: KnowledgeDocumentView });
      mark(key, "done", "");
    } catch {
      mark(key, "failed", "NETWORK");
    }
  }

  function addFiles(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (!picked.length) return;
    const folder = target;
    const items: UploadItem[] = picked.map((file) => {
      sequence.current += 1;
      return { key: `upload-${sequence.current}`, name: file.name, status: "pending", error: "" };
    });
    setUploads((current) => [...items, ...current]);
    void (async () => {
      for (const [index, file] of picked.entries()) await uploadOne(items[index].key, file, folder);
    })();
  }

  return (
    <Modal.Backdrop variant="blur" isOpen={state.isOpen} onOpenChange={state.setOpen}>
      <Modal.Container>
        <Modal.Dialog className="max-w-2xl">
          {({ close }) => (
            <>
              <Modal.Header className="flex-row items-start gap-3">
                <IconTile icon={FileUp} />
                <div className="min-w-0 flex-1">
                  <Modal.Heading>{t("upload.title")}</Modal.Heading>
                  <p className="text-sm text-muted">{t("upload.subtitle", { name: store.name })}</p>
                </div>
              </Modal.Header>
              <Modal.Body className="max-h-[70vh] space-y-4 overflow-y-auto">
                <FolderPicker
                  label={t("folders.parent")}
                  rootLabel={store.name}
                  folders={folders}
                  value={target}
                  onChange={setTarget}
                  isDisabled={uploading}
                />
                <Card
                  variant="secondary"
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={(event) => {
                    event.preventDefault();
                    addFiles(event.dataTransfer.files);
                  }}
                >
                  <Card.Header className="items-center text-center">
                    <Card.Title>{t("upload.drop")}</Card.Title>
                    <Card.Description>{t("upload.hint", { limit })}</Card.Description>
                  </Card.Header>
                  <Card.Content className="flex-wrap justify-center">
                    {SHOWN_TYPES.map((type) => (
                      <Chip key={type} size="sm" variant="soft">
                        {type}
                      </Chip>
                    ))}
                  </Card.Content>
                  <Card.Footer className="justify-center">
                    <input
                      ref={picker}
                      type="file"
                      multiple
                      accept={ACCEPT}
                      tabIndex={-1}
                      aria-hidden
                      className="sr-only"
                      onChange={(event) => {
                        const picked = event.currentTarget.files;
                        addFiles(picked);
                        event.currentTarget.value = "";
                      }}
                    />
                    <Button variant="secondary" onPress={() => picker.current?.click()}>
                      <Upload size={16} aria-hidden />
                      {t("upload.choose")}
                    </Button>
                  </Card.Footer>
                </Card>
                {needsOcr ? <p className="text-xs text-muted">{t("upload.ocrNotice")}</p> : null}

                {uploads.length ? (
                  <section aria-label={t("upload.queue")} className="space-y-2">
                    <Separator />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium text-foreground">{t("upload.queue")}</p>
                      <Button
                        size="sm"
                        variant="ghost"
                        isDisabled={uploads.every((item) => item.status === "pending")}
                        onPress={() => setUploads((current) => current.filter((item) => item.status === "pending"))}
                      >
                        {t("upload.clear")}
                      </Button>
                    </div>
                    <ul className="divide-y divide-border" aria-live="polite">
                      {uploads.map((item) => (
                        <li key={item.key} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                          <div className="min-w-0 flex-1">
                            <p className="break-all text-foreground">{item.name}</p>
                            {item.status === "failed" ? (
                              <p className="text-xs text-danger">{t("upload.error", { code: item.error, limit })}</p>
                            ) : null}
                          </div>
                          <Chip size="sm" variant="soft" color={UPLOAD_COLOR[item.status]}>
                            {item.status === "pending" ? <Spinner size="sm" color="current" /> : null}
                            {t("upload.status", { status: item.status })}
                          </Chip>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </Modal.Body>
              <Modal.Footer>
                <Button variant="tertiary" onPress={close}>
                  {tCommon("close")}
                </Button>
              </Modal.Footer>
            </>
          )}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  );
}
