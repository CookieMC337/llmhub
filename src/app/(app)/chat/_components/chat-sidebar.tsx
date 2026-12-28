"use client";

import { useHydrated } from "@/lib/hooks/use-hydrated";
import { memo, useCallback, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { Alert, Button, Drawer, Dropdown, Kbd, SearchField, Separator, Skeleton, Spinner, Tooltip, useOverlayState } from "@heroui/react";
import { MessagesSquare, MoreHorizontal, Pencil, Pin, PinOff, RotateCcw, SearchX, SquarePen, Trash2, type LucideIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import ConfirmDialog from "@/components/console/confirm-dialog";
import EmptyState from "@/components/console/empty-state";
import { useClock } from "@/lib/hooks/use-clock";
import { useConsoleTimeZone } from "@/lib/hooks/use-console-time-zone";
import { BELOW_LG, useMediaQuery } from "@/lib/hooks/use-media-query";
import type { ChatConversationSummary } from "@/types/chat";
import { COARSE_POINTER, groupConversations, plainPreview, shownUpdate } from "./chat-view";
import RenameDialog from "./rename-dialog";
import type { ChatStore } from "./use-chat";

type RowAction = "rename" | "pin" | "delete";

const ROW_ICONS: Record<RowAction, LucideIcon> = { rename: Pencil, pin: Pin, delete: Trash2 };

const ROW_TONE = {
  active: "bg-foreground/8 text-foreground",
  idle: "text-muted hover:bg-foreground/5 hover:text-foreground",
} as const;

const CLOCK_MS = 60_000;

function subscribeNothing() {
  return () => {};
}

function useApplePlatform(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent),
    () => false,
  );
}

function NewChatShortcut() {
  const t = useTranslations("Chat.sidebar");
  const apple = useApplePlatform();
  return (
    <Kbd>
      <Kbd.Content>{t("shortcut", { apple: String(apple) })}</Kbd.Content>
    </Kbd>
  );
}

const ConversationRow = memo(function ConversationRow({
  row,
  active,
  running,
  now,
  onSelect,
  onAction,
}: {
  row: ChatConversationSummary;
  active: boolean;
  running: boolean;
  now: Date;
  onSelect: (id: string) => void;
  onAction: (row: ChatConversationSummary, action: RowAction) => void;
}) {
  const t = useTranslations("Chat.sidebar");
  const format = useFormatter();
  const title = row.title || t("untitled");
  const preview = plainPreview(row.preview);
  const time = format.relativeTime(shownUpdate(row.updatedAt, now, CLOCK_MS), now);
  const menuLabel = t("menu", { title });
  const actions: RowAction[] = ["rename", "pin", "delete"];

  function select(event: MouseEvent<HTMLAnchorElement>) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    onSelect(row.id);
  }

  return (
    <li className="group relative">
      <a
        href={`?c=${encodeURIComponent(row.id)}`}
        onClick={select}
        aria-current={active ? "page" : undefined}
        className={`flex min-w-0 flex-col gap-0.5 rounded-xl py-2 pr-10 pl-2.5 motion-safe:transition-colors ${active ? ROW_TONE.active : ROW_TONE.idle}`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className={`truncate text-sm ${active ? "font-medium" : ""}`}>{title}</span>
          {running ? (
            <>
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent motion-safe:animate-pulse" />
              <span className="sr-only">{t("running")}</span>
            </>
          ) : null}
        </span>
        <span className="truncate text-xs text-muted">{preview ? t("meta", { time, preview }) : time}</span>
      </a>
      <div
        className={`absolute top-1/2 right-1 -translate-y-1/2 group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100 ${
          active ? "" : "pointer-fine:opacity-0"
        }`}
      >
        <Dropdown>
          <Button isIconOnly size="sm" variant="ghost" aria-label={menuLabel}>
            <MoreHorizontal size={14} aria-hidden />
          </Button>
          <Dropdown.Popover placement="bottom end">
            <Dropdown.Menu
              aria-label={menuLabel}
              onAction={(key) => {
                const action = actions.find((item) => item === key);
                if (action) onAction(row, action);
              }}
            >
              {actions.map((action) => {
                const Icon = action === "pin" && row.pinned ? PinOff : ROW_ICONS[action];
                const label = t("action", { action, pinned: String(row.pinned) });
                return (
                  <Dropdown.Item key={action} id={action} textValue={label} variant={action === "delete" ? "danger" : "default"}>
                    <Icon size={14} aria-hidden />
                    {label}
                  </Dropdown.Item>
                );
              })}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      </div>
    </li>
  );
});

function ListSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3 px-2.5 pt-2">
      <Skeleton className="h-3 w-16 rounded-lg" />
      {[0, 1, 2, 3, 4, 5].map((item) => (
        <div key={item} className="flex flex-col gap-1.5 py-1">
          <Skeleton className={`h-3.5 rounded-lg ${item % 2 ? "w-3/5" : "w-4/5"}`} />
          <Skeleton className="h-3 w-2/5 rounded-lg" />
        </div>
      ))}
    </div>
  );
}

function ConversationPanel({ chat, onSelected }: { chat: ChatStore; onSelected?: () => void }) {
  const t = useTranslations("Chat.sidebar");
  const tCommon = useTranslations("Common");
  const tError = useTranslations("Error");
  const timeZone = useConsoleTimeZone();
  const now = useClock(CLOCK_MS);
  const labelPrefix = useId();
  const renameState = useOverlayState();
  const deleteState = useOverlayState();
  const [target, setTarget] = useState<{ row: ChatConversationSummary; key: number } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const { list } = chat;
  const rows = list.data?.rows;
  const groups = useMemo(() => groupConversations(rows ?? [], now, timeZone), [rows, now, timeZone]);
  const searching = chat.query.trim().length > 0;
  const coarse = useMediaQuery(COARSE_POINTER);
  const hydrated = useHydrated();

  function select(id: string) {
    chat.openConversation(id);
    onSelected?.();
  }

  function act(row: ChatConversationSummary, action: RowAction) {
    if (action === "pin") {
      void chat.setPinned(row.id, !row.pinned);
      return;
    }
    setTarget((current) => ({ row, key: (current?.key ?? 0) + 1 }));
    if (action === "rename") renameState.open();
    else deleteState.open();
  }

  const handlers = useRef({ select, act });

  useLayoutEffect(() => {
    handlers.current = { select, act };
  });

  const onSelect = useCallback((id: string) => handlers.current.select(id), []);
  const onAction = useCallback((row: ChatConversationSummary, action: RowAction) => handlers.current.act(row, action), []);

  async function confirmDelete() {
    if (!target) return;
    setDeleting(true);
    await chat.remove(target.row.id);
    setDeleting(false);
  }

  return (
    <>
      <div className={`flex shrink-0 flex-col gap-3 pb-2 ${onSelected ? "pt-1" : "px-3 pt-3"}`}>
        <Tooltip delay={400} closeDelay={0} isDisabled={coarse || Boolean(onSelected)}>
          <Button
            fullWidth
            variant="secondary"
            onPress={() => {
              chat.startNew();
              onSelected?.();
            }}
          >
            <SquarePen size={16} aria-hidden />
            {t("newChat")}
          </Button>
          <Tooltip.Content placement="bottom" className="flex items-center gap-2">
            {t("newChat")}
            <NewChatShortcut />
          </Tooltip.Content>
        </Tooltip>
        {hydrated ? (
          <SearchField fullWidth aria-label={t("search")} value={chat.query} onChange={chat.setQuery}>
            <SearchField.Group>
              <SearchField.SearchIcon />
              <SearchField.Input autoComplete="off" placeholder={t("searchPlaceholder")} />
              <SearchField.ClearButton />
            </SearchField.Group>
          </SearchField>
        ) : (
          <Skeleton aria-hidden className="h-9 w-full rounded-xl" />
        )}
      </div>
      <nav
        aria-label={t("conversations")}
        aria-busy={list.pending}
        className={`min-h-0 flex-1 overflow-y-auto pb-3 ${onSelected ? "" : "px-3"}`}
      >
        {list.error && !list.data ? (
          <Alert status="danger" className="mt-2">
            <Alert.Indicator />
            <Alert.Content>
              <Alert.Title>{t("loadFailed")}</Alert.Title>
              <Alert.Description>{tError("code", { code: list.error })}</Alert.Description>
            </Alert.Content>
            <Button size="sm" variant="danger-soft" isPending={list.pending} onPress={list.reload}>
              {({ isPending }) => (
                <>
                  {isPending ? <Spinner color="current" size="sm" /> : <RotateCcw size={14} aria-hidden />}
                  {tCommon("retry")}
                </>
              )}
            </Button>
          </Alert>
        ) : list.pending || !list.data ? (
          <ListSkeleton />
        ) : groups.length === 0 ? (
          <div className="pt-2">
            <EmptyState
              icon={searching ? SearchX : MessagesSquare}
              title={t("empty", { searching: String(searching) })}
              description={t("emptyHint", { searching: String(searching) })}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-4 pt-1">
            {groups.map((group) => {
              const labelId = `${labelPrefix}-${group.id}`;
              return (
                <section key={group.id} aria-labelledby={labelId}>
                  <p id={labelId} className="px-2.5 pb-1 text-xs font-medium text-muted">
                    {t("group", { group: group.id })}
                  </p>
                  <ul className="flex flex-col gap-px">
                    {group.rows.map((row) => (
                      <ConversationRow
                        key={row.id}
                        row={row}
                        active={row.id === chat.openId}
                        running={chat.runningIds.has(row.id)}
                        now={now}
                        onSelect={onSelect}
                        onAction={onAction}
                      />
                    ))}
                  </ul>
                </section>
              );
            })}
            {list.data.nextCursor ? (
              <Button size="sm" variant="ghost" fullWidth isPending={chat.loadingMore} onPress={() => void chat.loadMore()}>
                {({ isPending }) => (
                  <>
                    {isPending ? <Spinner color="current" size="sm" /> : null}
                    {t("loadMore")}
                  </>
                )}
              </Button>
            ) : null}
          </div>
        )}
      </nav>
      {target ? (
        <RenameDialog key={target.key} state={renameState} title={target.row.title} onRename={(title) => chat.rename(target.row.id, title)} />
      ) : null}
      <ConfirmDialog
        state={deleteState}
        title={t("deleteTitle", { title: target?.row.title || t("untitled") })}
        description={t("deleteDescription")}
        confirmLabel={tCommon("delete")}
        cancelLabel={tCommon("cancel")}
        pending={deleting}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}

export default function ChatSidebar({
  chat,
  drawerOpen,
  onDrawerChange,
}: {
  chat: ChatStore;
  drawerOpen: boolean;
  onDrawerChange: (open: boolean) => void;
}) {
  const t = useTranslations("Chat.sidebar");
  const tCommon = useTranslations("Common");
  const compact = useMediaQuery(BELOW_LG);

  if (compact) {
    return (
      <Drawer.Backdrop variant="blur" isOpen={drawerOpen} onOpenChange={onDrawerChange}>
        <Drawer.Content placement="left">
          <Drawer.Dialog>
            <Drawer.CloseTrigger aria-label={tCommon("close")} />
            <Drawer.Header>
              <Drawer.Heading>{t("conversations")}</Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="flex min-h-0 flex-col p-0">
              <ConversationPanel chat={chat} onSelected={() => onDrawerChange(false)} />
            </Drawer.Body>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    );
  }

  return (
    <>
      <aside aria-label={t("conversations")} className="hidden w-72 shrink-0 flex-col bg-background lg:flex">
        <ConversationPanel chat={chat} />
      </aside>
      <Separator orientation="vertical" className="hidden lg:block" />
    </>
  );
}
