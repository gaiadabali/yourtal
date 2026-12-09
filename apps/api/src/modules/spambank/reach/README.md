# SpamBank pay-to-reach and group blocking

Ben's idea, "spam should pay to reach you" (APP-BUILD-LIST theme 8). The SpamBank address is the avatar's
real email channel: one mailbox per avatar, and everything here hangs off that mailbox.

## What is simulated (owner rule: no real payments)

- **Payments.** The only provider is `SimulatedReachPaymentProvider`. It moves no money and calls nothing
  outside the process. It is refused in production three times over: the config (`SPAMBANK_PAY_TO_REACH=simulated`
  with `APP_ENV=production` fails at boot), the provider's constructor, and the database
  (`spambank.reach_payment.provider` CHECK = `'simulated'`).
- **The member's credit.** A paid invoice becomes a line in the simulated cash ledger (`reward.cash_sim_entry`),
  the same ledger the reward basket uses. Members see it only while `REWARD_CASH_SIM_ENABLED=true`, which is
  also refused in production. The wallet's cash-out runs on the simulated rail only: nothing real leaves.
- **Prices.** The seeded defaults and bounds (`spambank.reach_rule`) are placeholders for the owner to
  confirm: AU AUD $1.00 (AUD $0.10 to AUD $100), ID Rp10.000 (Rp1.000 to Rp1.000.000), 7-day invoices.
- **The group-block numbers.** Threshold 25 members, privacy floor 10, 20 votes per member per day: seeded,
  for the owner to confirm.

Real: the invoice records, the notice email (it goes out through the existing auto-reply pipeline in
`redirect`/`live` modes), the folder moves, the votes, blocks, appeals and the audit trail.

## How it works

1. A message arrives from an authenticated bulk sender (the auto-reply's checks 1-7: DMARC pass, bulk
   markers, not no-reply, not a bounce, not ours, not freemail).
2. With `SPAMBANK_PAY_TO_REACH=simulated`, the auto-reply job (a) sends a sender the group shut out to Spam
   and stops, otherwise (b) issues an invoice at the member's price, keeps the message in Junk, and
   (c) sends the invoice-style notice instead of the pitch, still under every auto-reply guard (one per
   domain per 30 days, daily cap, kill switch, auto-pause, opt-out). `dry_run` issues invoices and sends
   nothing.
3. The notice links to `/spambank/pay/<domain>/<sig>` (HMAC of the domain, purpose `reach-pay:v1:`), which
   lists every open invoice of that domain. Paying one (simulated) marks it paid and credits the member in
   one transaction; the `spambank.reach-sweep` job (every 2 minutes) moves the message to the Inbox and
   expires unpaid invoices (the message stays in Junk).
4. Members vote to block senders that mailed them. At the threshold the sender is shut out in that region:
   open invoices are voided, new mail goes to Spam, payments are refused. The sender can appeal from the
   pay page; staff (`/staff/spambank/blocks`, ops) lift or uphold. Lifting clears the votes.

## Guardrails written as code (spambank/PLAN.md section 6)

- `noticeGuardrails()` checks the exact bytes of every notice before any slot is claimed: one-click
  unsubscribe (RFC 8058), `Auto-Submitted`, sender identity (GOD, ABN line, contact), "This is not a bill.
  Nothing is owed" (ACL s 40/43: no right to payment for unsolicited services is asserted), no image or
  pixel, and never the member's address. A failing notice is refused.
- No mail content reaches a business: the pay page and its API carry reference, price and dates only.
- Counts shown to members are null below the privacy floor (k >= 10, a CHECK in the database).
- One vote per member per sender (primary key), only on senders that mailed the member, daily vote cap,
  route rate limits, and an append-only audit trail whose member reference is nulled when the mailbox is erased.
- Regions never mix: every table has the region wall; an AU block does not touch ID.

## The wallet contract

A paid invoice writes exactly one row, in the same transaction as the payment:

| Column                          | Value                                                                |
| ------------------------------- | -------------------------------------------------------------------- |
| `reward.cash_sim_entry.user_id` | the mailbox owner's YourTal user id                                  |
| `region` / `currency`           | the mailbox's region and its currency (AU/AUD, ID/IDR)               |
| `amount_minor`                  | the invoice amount, integer minor units (> 0)                        |
| `kind`                          | `earn`                                                               |
| `campaign_id`                   | `NULL` (not from a campaign)                                         |
| `external_ref`                  | `spambank-reach:<invoice uuid>`, unique: a retry never credits twice |
| `created_at`, `available_at`    | the payment time (no holdback)                                       |
| `label`                         | `SpamBank: <sender domain>` (the wallet history line, max 120 chars) |

The wallet (`GET /api/wallet/holdings`) already sums these rows into its simulated cash balance. A wallet
that wants to label the source reads the `spambank-reach:` prefix. Erasure goes through the existing
`platform.erase_reward_subject`.
