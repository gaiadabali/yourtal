import { getFormatter, getTranslations } from "next-intl/server";
import type { SenderBlockStatus, StaffSenderBlock } from "@yourtal/contracts/spambank/reach";
import type { StaffSession } from "@yourtal/contracts/staff/session";
import { DataTable } from "@yourtal/ui/data-table";
import { Notice } from "@yourtal/ui/notice";
import { PageHeader } from "@yourtal/ui/page-header";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";
import { formatStaffTime } from "../staff-time";
import { SpambankBlockActions } from "./spambank-block-actions";
import { listSpambankBlocks } from "./spambank-blocks-data";

const TONE = {
  watch: "neutral",
  blocked: "danger",
  appealed: "warning",
  lifted: "success",
} as const satisfies Record<SenderBlockStatus, "neutral" | "danger" | "warning" | "success">;

/**
 * `/staff/spambank/blocks`: the senders members shut out in the staff member's region, their appeals,
 * and the lift or uphold decision. Support reads; `ops` decides. No member is named anywhere.
 */
export async function SpambankBlocksScreen({ session }: { readonly session: StaffSession }) {
  const t = await getTranslations("staff.spambank.blocks");
  const format = await getFormatter();
  const blocks = await listSpambankBlocks();
  const region = session.region;
  const canDecide = session.roles.includes("ops");
  const when = (iso: string) => formatStaffTime(format, iso, region);

  if (blocks === null) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("title")} description={t("intro")} />
        <Notice tone="warning">{t("unavailable")}</Notice>
      </div>
    );
  }

  const columns = [
    {
      key: "sender",
      header: t("columnSender"),
      cell: (row: StaffSenderBlock) => (
        <span className="break-all font-medium">{row.senderDomain}</span>
      ),
    },
    {
      key: "status",
      header: t("columnStatus"),
      cell: (row: StaffSenderBlock) => (
        <StatusBadge status={TONE[row.status]}>{t(`status.${row.status}`)}</StatusBadge>
      ),
    },
    {
      key: "votes",
      header: t("columnVotes"),
      cell: (row: StaffSenderBlock) => (
        <div className="flex flex-col">
          <span className="tabular-nums">{t("votes", { count: row.votes })}</span>
          {row.thresholdAtBlock === null ? null : (
            <Text as="span" size="caption" tone="muted">
              {t("threshold", { count: row.thresholdAtBlock })}
            </Text>
          )}
          {row.blockedAt === null ? null : (
            <Text as="span" size="caption" tone="muted">
              {t("blockedOn", { date: when(row.blockedAt) })}
            </Text>
          )}
        </div>
      ),
    },
    {
      key: "appeal",
      header: t("columnAppeal"),
      cell: (row: StaffSenderBlock) =>
        row.appealedAt === null ? (
          <Text as="span" tone="muted">
            {t("noAppeal")}
          </Text>
        ) : (
          <div className="flex max-w-xs flex-col gap-1">
            <Text as="span" size="caption" tone="muted">
              {t("appealedOn", { date: when(row.appealedAt), contact: row.appealContact ?? "" })}
            </Text>
            <Text as="span" size="body-sm" className="whitespace-pre-wrap break-words">
              {row.appealReason}
            </Text>
          </div>
        ),
    },
    {
      key: "decision",
      header: t("columnDecision"),
      cell: (row: StaffSenderBlock) => (
        <div className="flex flex-col gap-2">
          {row.decidedAt === null ? null : (
            <Text as="span" size="caption" tone="muted">
              {t("decidedOn", { date: when(row.decidedAt) })}
              {row.decisionReason === null ? "" : ` ${row.decisionReason}`}
            </Text>
          )}
          {canDecide && (row.status === "blocked" || row.status === "appealed") ? (
            <SpambankBlockActions domain={row.senderDomain} />
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("intro")} />
      {blocks.length === 0 ? (
        <Text tone="muted">{t("empty")}</Text>
      ) : (
        <DataTable
          caption={t("caption")}
          rows={[...blocks]}
          getRowKey={(row) => row.senderDomain}
          columns={columns}
        />
      )}
    </div>
  );
}
