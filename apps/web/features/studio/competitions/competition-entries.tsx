import { useTranslations } from "next-intl";
import type { BusinessCompetitionEntry } from "@yourtal/contracts/competition/competition";
import { DataTable } from "@yourtal/ui/data-table";
import { Text } from "@yourtal/ui/text";
import { AvatarMessageButton } from "@/features/studio/avatar-message/avatar-message-button";

export interface CompetitionEntriesProps {
  title: string;
  entries: readonly BusinessCompetitionEntry[];
  businessId: string;
  /** The API's `messagesAvailable` and the role's edit right: no column at all when false. */
  canMessage: boolean;
}

/** The entries as avatars: avatar name, avatar email and how to contact. Never a real person. */
export function CompetitionEntries({
  title,
  entries,
  businessId,
  canMessage,
}: CompetitionEntriesProps) {
  const t = useTranslations("competitions.studio.entries");
  if (entries.length === 0) {
    return (
      <Text size="body-sm" tone="muted">
        {t("none")}
      </Text>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <DataTable
        caption={t("caption", { title })}
        rows={[...entries]}
        getRowKey={(entry) => entry.entryId}
        columns={[
          { key: "name", header: t("avatarName"), cell: (entry) => entry.avatarName },
          {
            key: "email",
            header: t("avatarEmail"),
            cell: (entry) => entry.avatarEmail ?? "–",
          },
          {
            key: "via",
            header: t("contactVia"),
            cell: (entry) =>
              entry.contactVia === "avatar_email" ? t("viaAvatarEmail") : t("viaAvatarContacts"),
          },
          ...(canMessage
            ? [
                {
                  key: "message",
                  header: t("message"),
                  cell: (entry: BusinessCompetitionEntry) => (
                    <AvatarMessageButton
                      available
                      businessId={businessId}
                      target={{ entryId: entry.entryId }}
                      avatarName={entry.avatarName}
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
      <Text size="caption" tone="muted">
        {t("avatarsOnly")}
      </Text>
    </div>
  );
}
