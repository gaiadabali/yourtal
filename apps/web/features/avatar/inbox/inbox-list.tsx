"use client";

import { useState } from "react";
import { Inbox } from "lucide-react";
import { useTranslations } from "next-intl";
import type { AvatarInboxItem, AvatarInboxPage } from "@yourtal/contracts/avatar/avatar-inbox";
import { Button } from "@yourtal/ui/button";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Text } from "@yourtal/ui/text";
import { loadMoreInboxAction } from "./avatar-inbox-actions";
import { InboxItem } from "./inbox-item";

export interface InboxListProps {
  initial: Pick<AvatarInboxPage, "items" | "nextCursor" | "unread">;
}

/** The avatar's texts and post, newest first, with "Load more" while the API has another page. */
export function InboxList({ initial }: InboxListProps) {
  const t = useTranslations("avatarInbox");
  const demo = useTranslations("demo");
  const [items, setItems] = useState<readonly AvatarInboxItem[]>(initial.items);
  const [nextCursor, setNextCursor] = useState(initial.nextCursor);
  const [unread, setUnread] = useState(initial.unread);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const countRead = (prev: AvatarInboxItem | undefined, next: AvatarInboxItem | null) =>
    prev?.state === "unread" && next?.state !== "unread" ? 1 : 0;

  function update(next: AvatarInboxItem) {
    const prev = items.find((i) => i.id === next.id);
    setUnread((n) => Math.max(0, n - countRead(prev, next)));
    setItems((all) => all.map((i) => (i.id === next.id ? next : i)));
  }

  function discarded(id: string) {
    setUnread((n) =>
      Math.max(
        0,
        n -
          countRead(
            items.find((i) => i.id === id),
            null,
          ),
      ),
    );
    setItems((all) => all.filter((i) => i.id !== id));
  }

  async function loadMore() {
    if (nextCursor === null) return;
    setLoading(true);
    setLoadFailed(false);
    const result = await loadMoreInboxAction(nextCursor);
    setLoading(false);
    if (!result.ok) {
      setLoadFailed(true);
      return;
    }
    setItems((all) => {
      const seen = new Set(all.map((i) => i.id));
      return [...all, ...result.value.items.filter((i) => !seen.has(i.id))];
    });
    setNextCursor(result.value.nextCursor);
  }

  if (items.length === 0 && nextCursor === null) {
    return (
      <EmptyState
        headingLevel={2}
        icon={<Inbox className="size-10" />}
        title={t("empty.title")}
        description={t("empty.body")}
      />
    );
  }

  return (
    <section aria-label={t("listLabel")} className="flex flex-col gap-3">
      <Text size="body-sm" tone="muted" role="status">
        {t("unreadCount", { count: unread })}
      </Text>
      {/* One demo line for the list rather than one under every badge. */}
      {items.some((i) => i.simulated) ? (
        <Text size="caption" tone="muted">
          {demo("contacts")}
        </Text>
      ) : null}
      <ul className="flex flex-col gap-3">
        {items.map((item) => (
          <li key={item.id}>
            <InboxItem item={item} onUpdate={update} onDiscarded={discarded} />
          </li>
        ))}
      </ul>
      {loadFailed ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t("loadMoreFailed")}
        </Text>
      ) : null}
      {nextCursor !== null ? (
        <Button
          variant="secondary"
          className="min-h-11 w-full sm:w-auto sm:self-start"
          loading={loading}
          onClick={() => void loadMore()}
        >
          {t("loadMore")}
        </Button>
      ) : null}
    </section>
  );
}
