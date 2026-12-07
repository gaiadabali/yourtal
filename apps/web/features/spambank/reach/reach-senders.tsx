"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type {
  MemberSender,
  MemberSenders,
  SenderBlockStatus,
} from "@yourtal/contracts/spambank/reach";
import { Button } from "@yourtal/ui/button";
import { Section } from "@yourtal/ui/section";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";
import { dayDate } from "../mail-format";
import { MailNotice, useMailLocale } from "../mail-ui";
import { votesDisplay } from "./reach-format";
import { voteToBlockAction, withdrawVoteAction } from "./reach-actions";

const TONE = {
  watch: "neutral",
  blocked: "danger",
  appealed: "warning",
  lifted: "success",
} as const satisfies Record<SenderBlockStatus, "neutral" | "danger" | "warning" | "success">;

/** The words for a vote refusal, by the API's code. */
export function voteProblemKey(code: string | null): string {
  switch (code) {
    case "not_a_sender_of_yours":
      return "voteNotSender";
    case "daily_vote_limit":
      return "voteDailyLimit";
    case "already_blocked":
      return "voteAlreadyBlocked";
    default:
      return "voteFailed";
  }
}

/** Senders that mailed this person: vote to block one, or withdraw the vote. Counts below the floor stay hidden. */
export function ReachSenders({ initial }: { initial: MemberSenders }) {
  const t = useTranslations("spambank.reach");
  const locale = useMailLocale();
  const [items, setItems] = useState<MemberSender[]>(() => [...initial.items]);
  const [votesLeft, setVotesLeft] = useState(initial.votesLeftToday);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const floor = initial.privacyFloor;

  async function change(row: MemberSender, on: boolean) {
    setBusy(row.senderDomain);
    setProblem(null);
    const result = await (
      on ? voteToBlockAction(row.senderDomain) : withdrawVoteAction(row.senderDomain)
    ).catch(() => null);
    setBusy(null);
    if (!result?.ok) {
      const code = result?.error.kind === "http" ? result.error.code : null;
      return setProblem(t(voteProblemKey(code)));
    }
    const next = result.data;
    setItems((cur) =>
      cur.map((i) =>
        i.senderDomain === row.senderDomain
          ? { ...i, myVote: next.myVote, status: next.status, votes: next.votes }
          : i,
      ),
    );
    if (next.myVote !== row.myVote) setVotesLeft((n) => Math.max(0, n + (next.myVote ? -1 : 1)));
  }

  return (
    <Section title={t("sendersHeading")} description={t("sendersIntro", { floor })} level={2}>
      <Text size="caption" tone="muted" data-testid="reach-votes-left">
        {t("votesLeft", { count: votesLeft })}
      </Text>
      {problem ? <MailNotice tone="error">{problem}</MailNotice> : null}
      {items.length === 0 ? (
        <Text tone="muted">{t("sendersEmpty")}</Text>
      ) : (
        <ul
          className="divide-y divide-border-subtle border-y border-border-subtle"
          data-testid="reach-senders"
        >
          {items.map((row) => {
            const shown = votesDisplay(row.votes, floor);
            const canVote = (row.status === "watch" || row.status === "lifted") && !row.myVote;
            const canWithdraw = row.myVote && (row.status === "watch" || row.status === "lifted");
            return (
              <li
                key={row.senderDomain}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="break-all text-body-sm font-sans font-medium text-fg">
                    {row.senderDomain}
                  </span>
                  <Text size="caption" tone="muted">
                    {shown.kind === "floored"
                      ? t("votesFloored", { floor: shown.floor })
                      : t("votesCount", { count: shown.count })}
                    {" · "}
                    {t("lastMailed", { date: dayDate(row.lastSeenAt, locale) })}
                    {row.myVote ? ` · ${t("youVoted")}` : ""}
                  </Text>
                </div>
                <StatusBadge status={TONE[row.status]}>
                  {t(`senderStatus.${row.status}`)}
                </StatusBadge>
                {canVote ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy !== null || votesLeft === 0}
                    aria-label={t("voteAria", { domain: row.senderDomain })}
                    onClick={() => void change(row, true)}
                  >
                    {t("vote")}
                  </Button>
                ) : null}
                {canWithdraw ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    aria-label={t("withdrawAria", { domain: row.senderDomain })}
                    onClick={() => void change(row, false)}
                  >
                    {t("withdraw")}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
