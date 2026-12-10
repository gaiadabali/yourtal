import type { Fact, FactStatus } from "../../core/types";

/**
 * APPROVED: the owner approved the 83 LIVE rows on 2026-12-09 (APPROVED_ON below). NOT_BUILT, LEGAL_HOLD and
 * SIMULATED rows carry no approval and cannot: parseFacts throws if one is listed. A row that becomes LIVE later
 * stays unapproved until the owner signs it and its id is added to APPROVED_ON under that date.
 *
 * What YORTI may stand on (docs/32 §3). One fact per row:
 *
 *   id | status | source | page | core | keywords | text
 *
 *   status   LIVE (built and in production on yourtal main), NOT_BUILT, LEGAL_HOLD (built, but the wording waits
 *            on the owner's legal update), or SIMULATED (works in the app as a demo, no real money or post; the
 *            owner approved the status, OD-2). Only LIVE facts are indexed, given to the model or
 *            allowed to state a figure; the other rows are kept for the record and answered by a fixed line
 *            (canned.ts). A SIMULATED row is answered by the one approved demo line and is never called live.
 *   source   `L<n>` is yourtal-website@db406a1 `src/i18n/en-AU.ts` line n; `reg:` is a row of
 *            god/websites/redesign-2026-12-04/yourtal-claims.md; `site:` is that repo's `src/lib/site.ts`.
 *            LIVE text is the site's words, trimmed where a sentence mixed a LIVE claim with a held one.
 *   page     home, members, business, help, contact (the site page the fact is about)
 *   core     `core` = always in the model's context
 *
 * Status follows the claims register (2026-12-04, updates to 2026-12-08) and the app as it runs on the member host
 * with every new switch at its default, which is off (release/unbuilt-16, 2026-12-10). A row says what a member can
 * do today, not what the code can do once a switch is on:
 *
 *   - Demo money that works with the switches the host already has on (cash, cash-out, trading, deposit) is
 *     SIMULATED, and its text says "demo" plainly.
 *   - A feature behind a switch that is off (partner outlets, loyalty, the handover kinds, competitions, the
 *     avatar's inbox and mail) stays NOT_BUILT, and Yorti answers it with the neutral fixed line.
 *   - Switching a feature on is one change: add the switch to SWITCHED_ON, flip the row to SIMULATED (or LIVE, with
 *     the owner's signature in APPROVED_ON) and, for a topic, list its rows in TOPIC_FACTS (profile.ts).
 *     simulated.test.ts refuses a SIMULATED row whose switch is not in SWITCHED_ON.
 *   - wallet-terms and cash-out-help wait for the legal team's published terms, and the six LEGAL_HOLD rows wait
 *     for the owner's legal update: none of them changes here.
 * When a feature ships, the PR that ships it changes its rows here (plan §6).
 *
 * The tender's winning voucher is simulated: the commission is recorded at 0 and nothing is paid out. No fact may
 * claim real commission, real payouts or money moving through the tender.
 */
const TABLE = `
what | LIVE | L600 | help | core | about what is yourtal how does it work | YourTal rewards you for taking part. You watch videos from local businesses, answer a few questions about them and earn GOD points, which you spend on vouchers from those businesses.
adults | LIVE | L612 | help | core | age old how old join who can | You must be 18 or over to join YourTal.
where | LIVE | L624 | help | core | country available live australia | YourTal is for people in Australia.
free | LIVE | L616 | help | core | cost price free fee pay to join | Joining is free.
god | LIVE | L120 | home | core | company owner group who runs behind | YourTal is part of GOD (Global Omni Data), the Australian group behind YourTal and its sister products.
name | LIVE | L134 | home | - | name why called portal | Say YourTal fast and you get your portal: one door between you and every business that wants a word. They knock, you decide who gets in, and it costs them.
yorti | LIVE | L84 | home | - | mascot yorti who are you character | YORTI is the YourTal mascot, a friendly character with a ribbon-shaped face.
pick | LIVE | L139 | home | - | offer choose pick start | Choose an offer. Its length, its reward and what it asks of you are on show before you start, and they don't change once you press play.
play | LIVE | L143 | home | - | watch play finish stop early | Watch the video and answer a question or two. Stop early and you earn nothing. Finish, and the reward is yours.
bonus | LIVE | L553 | business | - | accuracy bonus extra percent right correct | The accuracy bonus is up to 40% extra, and it is only earned when every answer is correct.
counter | LIVE | L91 | home | - | how much reward amount each video | Every business sets its own reward, and your own counter starts at zero.
expire | LIVE | L641 | help | - | expire expiry lose points | Your points don't expire.
rpa | LIVE | L101 | home | - | rpa reward participation advertising services | RPA, Reward Participation Advertising, is the heart of YourTal: businesses reward you for taking part. Watch and answer.
bbf | LIVE | L106 | home | - | bbf best buy friend discount library tender services | BBF, Best Buy Friend, is a library of discount vouchers to search before you buy, and a tender: put a purchase up and businesses bid for it.
library | LIVE | L237 | home | - | discount library coupon search buy | The discount library is a library of discount vouchers. Search it before you buy, and look for the coupon for what you are about to buy.
tender | LIVE | L242 | home | - | tender bid purchase buy best price | The tender: say what you want to buy, businesses bid, and you pick the best price from the list. Every offer comes in one list, ranked by price, best price first. You pick the winner.
spambank | LIVE | L282 | home | - | spambank mail inbox email spam junk | Switch on Spambank in YourTal and you get a free email address, chosen for you. Marketing and bulk mail goes into Spam and Junk, so your Inbox is left for people and bills.
spambank-free | LIVE | L286 | home | - | spambank free stop cancel | Spambank is free to switch on, and you can stop at any time.
spambank-read | LIVE | L285 | home | - | spambank read phone mail app | You can read Spambank mail in YourTal, or in a phone mail app with its own app password.
spambank-app | LIVE | L700 | help | - | app password gmail apple mail outlook | To read Spambank mail in a phone mail app, make an app password in your mail settings and use it in an app such as Gmail, Apple Mail or Outlook. Revoking the password cuts that app off at once.
points | LIVE | L174 | home | - | god points earn spend | GOD points are earned for finishing a video and answering. Spend them on vouchers in the rewards catalogue.
vouchers | LIVE | L184 | home | - | voucher coupon swap counter | Swap points for a voucher from a local business. Show the code at the counter.
avatar | LIVE | reg:Avatar name is a name that isn't yours | home | - | avatar anonymous name email who | Every member gets an anonymous avatar name made by YourTal, a name that isn't theirs. Members who switch on Spambank also get a free YourTal email address, and the avatar uses it.
avatar-name | LIVE | reg:Avatar name is a name that isn't yours | home | - | avatar name choose pick | Avatar names are made by YourTal, so members can't type one in.
final | LIVE | L301 | home | - | already member sign in | Joining is free, and members must be 18 or over. Already a member? Open YourTal and pick up where you left off.
terms-first | LIVE | L358 | members | - | video page terms before | Each video has its own page. It tells you what you give and what you get, and then it keeps its word.
terms-length | LIVE | L360 | members | - | length how long | A video's page shows its length: how long the video runs.
terms-data | LIVE | L363 | members | - | data megabytes plan mobile | A video's page shows a rough data cost in megabytes, so you know what it uses on your plan.
terms-reward | LIVE | L365 | members | - | reward shown before | A video's page shows the reward: what you earn for finishing the video and answering.
terms-bonus | LIVE | L368 | members | - | accuracy bonus some videos | On some videos there is an accuracy bonus, an extra on top when every answer is right.
terms-questions | LIVE | L370 | members | - | how many questions | A video's page shows how many questions you will answer along the way.
terms-scoring | LIVE | L371 | members | - | scoring rule worked out | A video's page shows the scoring rule: in plain words, how the reward is worked out.
terms-kept | LIVE | L374 | members | - | change terms honoured | The terms on a video's page are the terms honoured. Length, reward and scoring rule never change once you start watching.
finish | LIVE | L381 | members | - | stop early without account guest | Stopping early earns nothing. You can watch some videos without an account, but that earns nothing either.
questions | LIVE | L385 | members | - | checkpoint questions time runs out wrong | The checkpoint questions check that the video landed. They are about the video, never about you. If time runs out on a question it counts as unanswered. You still earn the reward, just not the accuracy bonus.
pending | LIVE | L389 | members | - | pending wait available balance new account | New rewards stay pending for a short while so rewards stay fair for everyone, then they move to your available balance. A brand-new account can wait up to 3 days.
streak | LIVE | L393 | members | - | streak days row consecutive | Watch on consecutive days and you earn a bonus on day 3 and day 7. Missing a day never costs you anything.
catalogue | LIVE | L400 | members | - | rewards catalogue pick voucher price | Open the rewards catalogue and pick a voucher. Each one shows its price in points and what it is worth before you choose it.
voucher-use | LIVE | L401 | members | - | qr code wallet leftover minimum spend | Confirm, and the voucher appears in your Wallet with a QR code and a code to read out. Show it at the counter. It also says up front whether any leftover value carries over, is forfeited, or needs a minimum spend.
gift-auction | LIVE | L402 | members | - | gift give charity auction | Some vouchers can be gifted once to another member. You can also list one for a charity auction, where the winning bid goes to the charity.
no-public | LIVE | L413 | members | - | public profile comments followers see | There are no public profiles, comments or follower counts.
your-info | LIVE | L414 | members | - | see correct delete information request | You can ask to see, correct or delete your information at any time.
daily-limit | LIVE | L429 | members | - | limit daily maximum cap | There is a limit on how much you can earn each day, so rewards stay fair and sustainable. The app tells you when you reach it.
one-account | LIVE | L433 | members | - | one account bots scripts multiple suspend | Members must be 18 or over, with one account each. No bots, scripts or extra accounts. If we find them, we may cancel the points involved and suspend the account.
email-check | LIVE | L437 | members | - | email check verify passkey fingerprint face | Before you can earn, YourTal checks your email address. It may also ask you to add a passkey, which lets you sign in with your face, fingerprint or screen lock.
web-app | LIVE | L446 | members | - | download app store browser phone home screen | YourTal is a web app, so there is nothing to download from an app store. Open it in your browser. On a phone you can add it to your home screen from the browser menu.
start | LIVE | L451 | members | - | start join | Join for free, or open YourTal if you are already a member.
join-link | LIVE | site:MEMBER_URL | home | - | join sign up register sign in login link | New members join at https://member.yourtal.gaiada.com/register and members sign in at https://member.yourtal.gaiada.com/login.
biz-what | LIVE | L457 | business | - | business advertise reward customers | On YourTal a business rewards potential customers for watching, answering and taking part, and pays only when they do. It hand-picks who it reaches and sets a budget it controls.
biz-earn-only | LIVE | L485 | business | - | pay scroll past charged | A person earns a reward only after they finish the business's video and answer. If they scroll past, the business doesn't pay for them.
no-prices | LIVE | L462 | business | - | price cost pricing package how much business | There are no prices on the website. Talk to the team, or start in Studio and see the point packages on sale.
audience | LIVE | L561 | business | - | target audience interest area suburb postcode | A business can reach every member, or aim by interest and by area, from suburb to postcode. Every member is 18 or over.
biz-register | LIVE | L526 | business | - | register business account verify studio | Create a business account in Studio. A business is verified first, and the verification steps are in Studio.
biz-upload | LIVE | L530 | business | - | upload video chapters write questions | Add your video, split it into chapters if you like, and write the checkpoint questions. They check that your message landed.
biz-reward | LIVE | L534 | business | - | set reward limits length budget cap | Choose what a person earns, within the limits for a video of that length. Set a total budget and an optional daily cap.
biz-review | LIVE | L538 | business | - | review approve categories allowed | Every campaign is reviewed before anyone sees it. Some product categories are not allowed, and Studio tells you when that applies.
biz-terms | LIVE | L542 | business | - | earn points finishing terms | A person earns points only after finishing the video and answering. The terms they saw first are the terms they get.
biz-vouchers | LIVE | L546 | business | - | list vouchers stock expiry locations staff | A business lists vouchers with a stock, an expiry and the locations where they work. Members redeem them with the points they earned, and staff check each code at the counter.
biz-reward-kinds | LIVE | L553 | business | - | fixed reward base bonus | A business offers a fixed reward for watching and answering, or a base reward plus an accuracy bonus.
biz-budget | LIVE | L557 | business | - | budget billing alerts buy points | A total budget, and an optional daily cap. A business buys points in Billing to fund the rewards. Budget alerts appear at 50, 80 and 100% used.
boost | LIVE | L565 | business | - | boost bid slots home | A business can bid to show a live campaign in the top boosted slots on Home. It is billed daily, separately from points, and it never changes what people earn.
reports | LIVE | L572 | business | - | reports results completion accuracy recall | Reports cover completion, accuracy, recall and how many of a business's vouchers were redeemed. When too few people have seen a campaign, the numbers wait until there are enough.
report-sources | LIVE | L574 | business | - | report numbers where from | Each number in a report says where it comes from: read from a record, answered by a person, worked out by a rule, or set up by the business. Where a report can't show something yet, it names the gap instead of guessing.
no-figures | LIVE | L576 | business | - | reach sales figures statistics how many members | We won't quote reach or sales figures. Studio shows what a business's own campaigns did.
roles | LIVE | L579 | business | - | team roles invite invoice billing | Billing comes with an invoice for each purchase. A business invites its team by email and gives each person a role: Owner, Admin, Marketer, Merchandiser, Finance or Analyst.
two-person | LIVE | L582 | business | - | approve second person credentials | Some changes need a second person to approve, such as a large cut to a voucher's value or rotating API credentials.
biz-start | LIVE | L709 | help | - | start campaign how studio submit | To start a campaign, start in Studio. Register your business, upload a video, write the questions, set the reward and the budget, and submit it for review.
biz-final | LIVE | L584 | business | - | talk reply business | Start in Studio, or tell us about your business and we will reply.
how-earn | LIVE | L633 | help | - | how earn reward watch | Pick a video, watch it to the end and answer the questions that appear along the way. Every video shows its reward before you start, and that never changes once you press play.
pending-why | LIVE | L637 | help | - | pending why spend | New rewards stay pending for a short while before you can spend them. This keeps rewards fair for everyone. Your wallet shows when they become available.
points-wrong | LIVE | L653 | help | - | wrong missing points problem mistake | Something wrong with your points? Email the team and tell them what happened. They review every case and put mistakes right.
redeem | LIVE | L662 | help | - | redeem voucher use | Choose a voucher in the rewards catalogue, confirm it, and show the code at the business. The voucher appears in your Wallet with a QR code.
partial | LIVE | L666 | help | - | part voucher balance single use | Whether you can use part of a voucher depends on the voucher, and it says so before you redeem. Some carry the balance over, some are single use, and some need a minimum spend.
gift | LIVE | L670 | help | - | gift give voucher someone friend | You can gift a voucher once to another member.
delete | LIVE | L687 | help | - | delete close account | To delete your account, contact the team to ask for it.
reviewed | LIVE | L713 | help | - | reviewed verified campaign | Every campaign is reviewed before it goes live, and a business is verified first.
contact | LIVE | L744 | contact | - | contact email team support help human | Email the team at GOD, the company behind YourTal, at hello@god.gaiada.com. One address covers businesses, help and privacy.
contact-biz | LIVE | L749 | contact | - | campaign talk before start | Thinking about a campaign? Email the team about your business and what you would like to promote, or start in Studio.
contact-help | LIVE | L756 | contact | - | help account sign in voucher problem | Something wrong with your points, a voucher or your sign-in? Tell the team the email you joined with and what happened.
contact-privacy | LIVE | L762 | contact | - | privacy request see correct delete | To see, correct or delete your information, email the team saying which request it is and the email on your account.
no-passwords | LIVE | L767 | contact | - | password card send | Please don't send passwords or full card numbers by email.
notice | LIVE | L732 | home | - | privacy notice policy | The GOD brands share one GOD Group Privacy Notice.
trust | LIVE | site:TRUST_URL | home | - | trust privacy data stored | The GOD Group Privacy Notice and how YourTal handles information are on the trust and privacy page, https://god.gaiada.com/trust-and-privacy/.
cash | SIMULATED | L169 | home | - | - | Demo: cash is Australian dollars for taking part, paid into your wallet, but it is demo money and no real money moves.
cash-out | SIMULATED | L155 | home | - | - | Demo: you can ask to cash out the cash part of your rewards, but nothing is paid into a real bank account.
cash-out-help | NOT_BUILT | L649 | help | - | - | Cash rewards come out of your wallet, and the rules for cash-out and trading are in the terms.
wallet-2 | NOT_BUILT | L158 | home | - | - | Spend at partner outlets and each dollar in your wallet can be worth up to $2.
trade | SIMULATED | L162 | home | - | - | Demo: you can trade or sell what is in your wallet, by giving an item to another member or selling it for demo cash. No real money moves.
wallet-terms | NOT_BUILT | L441 | members | - | - | Cash, cash-out, partner outlets and trading each have their own terms.
loyalty | NOT_BUILT | L179 | home | - | - | A business's loyalty points, added for you.
freebies | NOT_BUILT | L189 | home | - | - | Freebies: samples and giveaways for the people who take part.
prizes | NOT_BUILT | L194 | home | - | - | Prizes for the winners of a draw, kept in a prize vault.
entries | NOT_BUILT | L199 | home | - | - | Competition entries in the business's draw and GOD's draw.
gifts | NOT_BUILT | L204 | home | - | - | Instant gifts the moment you finish.
effortless | NOT_BUILT | L111 | home | - | - | Effortless Freebies: entry forms filled in with the avatar's details.
avatar-contact | NOT_BUILT | L209 | home | - | - | The avatar's own phone number and a real P.O. Box in its name.
avatar-mail | NOT_BUILT | L409 | members | - | - | Competitions, freebies and business mail go to the avatar.
channels | NOT_BUILT | L495 | business | - | - | One plan rewards participation in TV, radio, print, online, direct mail, text, sampling and events.
deposit | SIMULATED | L500 | business | - | - | Demo: a business can put cash on deposit for its rewards, and nothing is charged. Unspent cash goes back to the business, and other rewards carry on after the cash runs out.
levels | LEGAL_HOLD | L291 | home | - | - | Higher profile levels open better-paying offers.
groups-only | LEGAL_HOLD | L412 | members | - | - | Businesses never see your name, email address or individual activity.
no-sell | LEGAL_HOLD | L683 | help | - | - | We don't sell your personal information.
guarantee | LEGAL_HOLD | L485 | business | - | - | Guaranteed participation or you don't pay.
deepest | LEGAL_HOLD | L503 | business | - | - | The deepest consumer profiles in Australia.
budget-stop | LEGAL_HOLD | L534 | business | - | - | Points rewards stop when the budget is spent.
`;

/**
 * The switches each of the 16 once-unbuilt features needs before a member can use it (docs/16 AD to AG, plan §2.4).
 * An empty list means no switch is needed. Names are env names in apps/api/src/config/env.schema.ts; a value is
 * written where the feature needs one.
 */
export const FLAG_GATES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  cash: ["REWARD_CASH_SIM_ENABLED"],
  "cash-out": ["REWARD_CASH_SIM_ENABLED"],
  "cash-out-help": ["WALLET_TERMS_PUBLISHED"],
  "wallet-2": ["REWARD_CASH_SIM_ENABLED", "PARTNER_OUTLETS"],
  trade: ["REWARD_CASH_SIM_ENABLED"],
  "wallet-terms": ["WALLET_TERMS_PUBLISHED"],
  loyalty: ["LOYALTY_PARTNER_DRIVER=simulated"],
  freebies: ["REWARD_HANDOVERS"],
  prizes: ["REWARD_HANDOVERS", "COMPETITIONS_STAGING_MODE"],
  entries: ["COMPETITIONS_STAGING_MODE"],
  gifts: ["REWARD_HANDOVERS"],
  effortless: ["REWARD_HANDOVERS"],
  "avatar-contact": ["AVATAR_INBOX"],
  "avatar-mail": ["AVATAR_INBOX", "AVATAR_MESSAGES"],
  channels: [],
  deposit: ["REWARD_CASH_SIM_ENABLED"],
});

/**
 * The switches that are on at go-live. REWARD_CASH_SIM_ENABLED has been on at the member host since 2026-12-08
 * (read 2026-12-09). Every switch added by the unbuilt-16 work is off, and COMPETITIONS_STAGING_MODE is unset there.
 */
export const SWITCHED_ON: readonly string[] = Object.freeze(["REWARD_CASH_SIM_ENABLED"]);

const PAGE: Readonly<Record<string, string>> = {
  home: "/",
  members: "/for-viewers/",
  business: "/for-businesses/",
  help: "/help/",
  contact: "/contact/",
};
const STATUSES: readonly FactStatus[] = ["LIVE", "NOT_BUILT", "LEGAL_HOLD", "SIMULATED"];
const EN_AU = "yourtal-website@db406a1 src/i18n/en-AU.ts:";

/**
 * The owner's sign-offs, date to fact ids. Only a LIVE row may be listed: parseFacts throws on anything else, so a
 * NOT_BUILT, LEGAL_HOLD or SIMULATED row can never carry an approval.
 */
export const APPROVED_ON: Readonly<Record<string, readonly string[]>> = {
  "2026-12-09": [
    "what",
    "adults",
    "where",
    "free",
    "god",
    "name",
    "yorti",
    "pick",
    "play",
    "bonus",
    "counter",
    "expire",
    "rpa",
    "bbf",
    "library",
    "tender",
    "spambank",
    "spambank-free",
    "spambank-read",
    "spambank-app",
    "points",
    "vouchers",
    "avatar",
    "avatar-name",
    "final",
    "terms-first",
    "terms-length",
    "terms-data",
    "terms-reward",
    "terms-bonus",
    "terms-questions",
    "terms-scoring",
    "terms-kept",
    "finish",
    "questions",
    "pending",
    "streak",
    "catalogue",
    "voucher-use",
    "gift-auction",
    "no-public",
    "your-info",
    "daily-limit",
    "one-account",
    "email-check",
    "web-app",
    "start",
    "join-link",
    "biz-what",
    "biz-earn-only",
    "no-prices",
    "audience",
    "biz-register",
    "biz-upload",
    "biz-reward",
    "biz-review",
    "biz-terms",
    "biz-vouchers",
    "biz-reward-kinds",
    "biz-budget",
    "boost",
    "reports",
    "report-sources",
    "no-figures",
    "roles",
    "two-person",
    "biz-start",
    "biz-final",
    "how-earn",
    "pending-why",
    "points-wrong",
    "redeem",
    "partial",
    "gift",
    "delete",
    "reviewed",
    "contact",
    "contact-biz",
    "contact-help",
    "contact-privacy",
    "no-passwords",
    "notice",
    "trust",
  ],
};

/** Parse the table. Any malformed row (no status, unknown page, no source, a repeated id) throws at load. */
export function parseFacts(
  table: string,
  approvals: Readonly<Record<string, readonly string[]>> = {},
): Fact[] {
  const approvedOn = new Map<string, string>();
  for (const [date, ids] of Object.entries(approvals)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`approval date "${date}" is bad`);
    for (const id of ids) {
      if (approvedOn.has(id)) throw new Error(`fact ${id} is approved twice`);
      approvedOn.set(id, date);
    }
  }
  const seen = new Set<string>();
  const facts = table
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => {
      const cells = line.split(" | ").map((c) => c.trim());
      const [id = "", status = "", source = "", page = "", core = "", keywords = ""] = cells;
      const text = cells.slice(6).join(" | ");
      const path = PAGE[page];
      if (!/^[a-z0-9-]+$/.test(id) || seen.has(id))
        throw new Error(`fact id "${id}" is bad or repeated`);
      if (!STATUSES.includes(status as FactStatus)) throw new Error(`fact ${id} has no status`);
      if (path === undefined) throw new Error(`fact ${id} has an unknown page`);
      if (!/^(?:L\d+|reg:.+|site:.+)$/.test(source)) throw new Error(`fact ${id} has no source`);
      if (text === "") throw new Error(`fact ${id} has no text`);
      if (approvedOn.has(id) && status !== "LIVE")
        throw new Error(`fact ${id} is ${status}, so it cannot carry an approval`);
      seen.add(id);
      return {
        id,
        text,
        status: status as FactStatus,
        source: source.startsWith("L") ? `${EN_AU}${source.slice(1)}` : source,
        approvedOn: approvedOn.get(id) ?? null,
        page: path,
        ...(keywords === "-" ? {} : { keywords }),
        ...(core === "core" ? { core: true } : {}),
      };
    });
  for (const id of approvedOn.keys())
    if (!seen.has(id)) throw new Error(`approved fact ${id} is not in the table`);
  return facts;
}

export const FACTS: readonly Fact[] = Object.freeze(parseFacts(TABLE, APPROVED_ON));
