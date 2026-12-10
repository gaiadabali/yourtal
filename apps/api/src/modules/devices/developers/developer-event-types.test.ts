import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { webhookDeliveryEventSchema } from "@yourtal/contracts/device/webhook-delivery-event";
import {
  LOYALTY_CREDIT_REQUESTED_EVENT,
  loyaltyCreditRequestedPayloadSchema,
} from "@yourtal/contracts/reward/loyalty-credit-requested-event";
import {
  DEVELOPER_EVENT_TYPES,
  LIVE_DEVELOPER_EVENT_TYPES,
  PLANNED_DEVELOPER_EVENT_TYPES,
} from "./developer-event-types";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../..");

function sourcesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (name === "node_modules" || name === "dist" || name === ".next") return [];
    if (statSync(full).isDirectory()) return sourcesUnder(full);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [full] : [];
  });
}

describe("loyalty.credit_requested (WP3-T7)", () => {
  const payload = {
    businessId: "biz-1",
    schemeName: "Bean Club",
    memberRef: "YT-ABCDEFGH23",
    points: 120,
    holdingRef: "00000000-0000-4000-8000-000000000101",
  };

  it("is defined and listed, as planned and not live", () => {
    expect(LOYALTY_CREDIT_REQUESTED_EVENT).toBe("loyalty.credit_requested");
    expect(DEVELOPER_EVENT_TYPES).toContain("loyalty.credit_requested");
    expect(PLANNED_DEVELOPER_EVENT_TYPES).toEqual(["loyalty.credit_requested"]);
    expect(LIVE_DEVELOPER_EVENT_TYPES).not.toContain("loyalty.credit_requested");
    expect(LIVE_DEVELOPER_EVENT_TYPES).toEqual([
      "voucher.captured",
      "voucher.refunded",
      "voucher.expired",
    ]);
  });

  it("has a payload of the scheme, our member number, the points and our reference only", () => {
    expect(loyaltyCreditRequestedPayloadSchema.parse(payload)).toEqual(payload);
    // Nothing that names the member can ride along, and a made-up number is refused.
    for (const extra of [
      { userId: "u-1" },
      { email: "a@b.example" },
      { name: "A Member" },
      { loyaltyNumber: "123456" },
    ]) {
      expect(loyaltyCreditRequestedPayloadSchema.safeParse({ ...payload, ...extra }).success).toBe(
        false,
      );
    }
    expect(
      loyaltyCreditRequestedPayloadSchema.safeParse({ ...payload, memberRef: "jane@x.example" })
        .success,
    ).toBe(false);
    expect(loyaltyCreditRequestedPayloadSchema.safeParse({ ...payload, points: 0 }).success).toBe(
      false,
    );
  });

  it("cannot be queued for delivery yet: the delivery queue refuses it", () => {
    const sent = webhookDeliveryEventSchema.safeParse({
      businessId: "00000000-0000-4000-8000-000000000001",
      eventType: LOYALTY_CREDIT_REQUESTED_EVENT,
      payload,
      idempotencyKey: "k-1",
    });
    expect(sent.success).toBe(false);
  });

  it("is not published, queued or sent by any source file", () => {
    const allowed = new Set(
      [
        "packages/contracts/src/reward/loyalty-credit-requested-event.ts",
        "apps/api/src/modules/devices/developers/developer-event-types.ts",
      ].map((p) => path.join(repoRoot, p)),
    );
    const roots = ["apps", "packages"].flatMap((top) =>
      readdirSync(path.join(repoRoot, top)).map((name) => path.join(repoRoot, top, name, "src")),
    );
    const mentions = roots
      .filter((root) => {
        try {
          return statSync(root).isDirectory();
        } catch {
          return false;
        }
      })
      .flatMap(sourcesUnder)
      .filter((file) => !allowed.has(file))
      .filter((file) => {
        const text = readFileSync(file, "utf8");
        return (
          text.includes("loyalty.credit_requested") ||
          text.includes("LOYALTY_CREDIT_REQUESTED_EVENT") ||
          text.includes("loyalty-credit-requested-event") ||
          text.includes("PLANNED_DEVELOPER_EVENT_TYPES")
        );
      })
      .map((file) => path.relative(repoRoot, file).replaceAll("\\", "/"));
    expect(mentions).toEqual([]);
  });
});
