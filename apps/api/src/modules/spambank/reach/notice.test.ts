import { describe, expect, it } from "vitest";
import { buildNoticeMessage, noticeGuardrails, NOTHING_OWED_LINE } from "./notice";
import type { NoticeInput } from "./notice";

const input: NoticeInput = {
  id: "00000000-0000-4000-8000-000000000001",
  replyDomain: "spambank.yourtal.gaiada.com",
  to: "news@megamart.com.au",
  originalMessageIds: ["orig-1@megamart.com.au"],
  originalReferences: [],
  optout: {
    oneClick: "https://yourtal.gaiada.com/api/spambank/optout/megamart.com.au/sig",
    page: "https://yourtal.gaiada.com/spambank/optout/megamart.com.au/sig",
  },
  payPage: "https://yourtal.gaiada.com/spambank/pay/megamart.com.au/sig",
  invoice: {
    ref: "SB-ABCDEFGHJK",
    currency: "AUD",
    amountMinor: 150,
    expiresAt: new Date("2026-12-14T00:00:00Z"),
  },
  abnLine: "ABN 00 000 000 000 (to be confirmed)",
  contactEmail: "hello@god.gaiada.com",
  date: new Date("2026-12-07T00:00:00Z"),
};

const MEMBER = "geewizduck@yourtal.gaiada.com";

function decode(raw: string): string {
  return raw
    .replace(/=\r\n/g, "")
    .replace(/=([0-9A-F]{2})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

describe("pay-to-reach notice", () => {
  it("states the price, the reference and the pay link, and says nothing is owed", () => {
    const message = buildNoticeMessage(input);
    const text = decode(message.raw);
    expect(message.subject).toBe("Price to open your message (SB-ABCDEFGHJK)");
    expect(text).toContain("Price to open: AUD $1.50");
    expect(text).toContain(input.payPage);
    expect(text).toContain(NOTHING_OWED_LINE);
    expect(text).toContain("simulated");
  });

  it("passes the Spam Act / ACL guardrails", () => {
    expect(noticeGuardrails(buildNoticeMessage(input).raw, { memberAddress: MEMBER })).toEqual([]);
  });

  it("is plain text, automatic and one-click unsubscribable", () => {
    const { raw } = buildNoticeMessage(input);
    expect(raw).toMatch(/^Content-Type: text\/plain; charset=utf-8$/m);
    expect(raw).toMatch(/^Auto-Submitted: auto-replied$/m);
    expect(raw).toMatch(/^List-Unsubscribe-Post: List-Unsubscribe=One-Click$/m);
    expect(raw).toMatch(/^In-Reply-To: <orig-1@megamart\.com\.au>$/m);
  });

  it("refuses a notice that drops a guardrail or names the member", () => {
    const { raw } = buildNoticeMessage(input);
    expect(
      noticeGuardrails(raw.replace(/^List-Unsubscribe-Post.*$/m, ""), { memberAddress: MEMBER }),
    ).toContain("no RFC 8058 header");
    expect(noticeGuardrails(`${raw}\r\n${MEMBER}`, { memberAddress: MEMBER })).toContain(
      "names the member's address",
    );
    expect(
      noticeGuardrails(raw.replace("This is not a bill.", "Pay now."), { memberAddress: MEMBER }),
    ).toContain("does not say nothing is owed");
  });
});
