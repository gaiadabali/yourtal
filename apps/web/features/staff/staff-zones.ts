import type { Route } from "next";
import type { StaffRole } from "@yourtal/contracts/staff/session";

export interface StaffZone {
  readonly key: string;
  readonly href: Route;
  /** Who sees it in the nav. A courtesy only: each zone's API is Cerbos-gated on its own. */
  readonly roles: readonly StaffRole[];
}

const EVERY_WORKING_ROLE: readonly StaffRole[] = [
  "support",
  "moderator",
  "risk_analyst",
  "finance",
  "ops",
];

/** One entry per built console section; later Phase 9 tasks add theirs here. */
export const STAFF_ZONES: readonly StaffZone[] = [
  { key: "overview", href: "/staff", roles: EVERY_WORKING_ROLE },
  { key: "businesses", href: "/staff/businesses", roles: ["ops"] },
  // 13.21.a: the charity registry review, ops only per charity.yaml.
  { key: "charities", href: "/staff/charities", roles: ["ops"] },
  // 13.22.g: open auctions and the cancel action, ops only per auction.yaml.
  { key: "auctions", href: "/staff/auctions", roles: ["ops"] },
  { key: "moderation", href: "/staff/moderation", roles: ["moderator"] },
  // TASKS.md 9.4: users and support. A courtesy list here -- the API's own
  // user_account.yaml is the real gate (risk suspends/reinstates/sets the
  // trust tier; support opens cases and issues goodwill; both search/view).
  { key: "users", href: "/staff/users", roles: ["support", "risk_analyst"] },
  // TASKS.md 9.4.d, K13: the captured-voucher dispute queue -- support and
  // finance, per voucher_dispute.yaml.
  { key: "disputes", href: "/staff/disputes", roles: ["support", "finance"] },
  // TASKS.md 10.5.a: the real RiskGate's manual-review queue -- risk_analyst
  // only, per risk_flag.yaml (same separation of duties as suspend/reinstate).
  { key: "risk", href: "/staff/risk", roles: ["risk_analyst"] },
  // TASKS.md 9.5: coverage/rate/marketing/purchases/settings -- finance and
  // ops both see the zone; the rate screen inside it (B) is finance-only,
  // enforced by ledger_adjustment.yaml, not this courtesy list.
  { key: "economy", href: "/staff/economy", roles: ["finance", "ops"] },
  // TASKS.md 10.6.a: weekly statements, disputes and payout approval --
  // finance runs it, ops can see and act on the queue too, per
  // billing.yaml's own `staff-work-the-settlement-queue` rule. Payout
  // approval itself is finance-only (ledger_adjustment.yaml).
  { key: "settlement", href: "/staff/settlement", roles: ["finance", "ops"] },
  // WP1-T3: which money and vendor legs are simulated. Finance and ops, per platform_setting.yaml.
  { key: "simulations", href: "/staff/simulations", roles: ["finance", "ops"] },
  // WP1-T8: the member cash-out queue, finance only, per reward_cash_out.yaml.
  { key: "cashOuts", href: "/staff/cash-outs", roles: ["finance"] },
  // WP2-T5: partner outlet settlements, finance only, per outlet_settlement.yaml.
  { key: "outletSettlements", href: "/staff/outlet-settlements", roles: ["finance"] },
  // WP5-T4: competitions, audit trail, permits and GOD's draw. Admin and ops read, per platform_setting.yaml (view); permits and GOD's draw are admin only (set_feature_flag), enforced by the API.
  { key: "competitions", href: "/staff/competitions", roles: ["ops", "admin"] },
  // Spambank (BUILD.md 4.7, 5.4). Leads: ops and support, per spambank_lead.yaml
  // (T7). Auto-reply controls: platform_setting view is admin and ops.
  { key: "spambankLeads", href: "/staff/spambank/leads", roles: ["ops", "support"] },
  { key: "spambankAutoreply", href: "/staff/spambank/autoreply", roles: ["ops", "admin"] },
  // Group blocks and appeals: support reads, ops decides (same resource as the leads).
  { key: "spambankBlocks", href: "/staff/spambank/blocks", roles: ["ops", "support"] },
];

export function zonesFor(roles: readonly StaffRole[]): readonly StaffZone[] {
  return STAFF_ZONES.filter((zone) => zone.roles.some((role) => roles.includes(role)));
}
