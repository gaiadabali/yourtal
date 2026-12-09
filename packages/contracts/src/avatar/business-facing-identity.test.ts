import { describe, expect, it } from "vitest";
import * as z from "zod";
import {
  AVATAR_FIELD_NAMES,
  REAL_IDENTITY_FIELD_PATTERNS,
  businessFacingMemberSchema,
  toBusinessFacingMember,
} from "./avatar";
import type { Avatar } from "./avatar";
import * as counterRedemption from "../device/counter-redemption";
import * as studioRedemptions from "../device/studio-redemptions";
import * as partnerAction from "../device/partner-action";
import * as webhookDelivery from "../device/webhook-delivery-event";
import * as campaignReport from "../report/campaign-report";
import * as voucherStatusReport from "../report/voucher-status-report";
import * as auction from "../auction/auction";
import * as boost from "../studio/boost";
import * as competition from "../competition/competition";
import * as tender from "../tender/tender";
import * as holdingHandover from "../reward/holding-handover";

/**
 * Businesses only ever deal with the avatar. Every schema a business (a brand in Studio, a counter
 * device, a merchant's webhook, a partner app's server, a charity watching its auctions) receives
 * about a member is walked here, at every depth, and must name no field that identifies the real
 * person. A member reference has to be `businessFacingMemberSchema`, whose fields are the avatar's.
 */
const BUSINESS_FACING_MODULES: Record<string, Record<string, unknown>> = {
  "device/counter-redemption": counterRedemption,
  "device/studio-redemptions": studioRedemptions,
  "device/partner-action": partnerAction,
  "device/webhook-delivery-event": webhookDelivery,
  "report/campaign-report": campaignReport,
  "report/voucher-status-report": voucherStatusReport,
  "auction/auction": auction,
  "studio/boost": boost,
  "competition/competition": competition,
  "tender/tender": tender,
  "reward/holding-handover": holdingHandover,
};

type JsonNode = Record<string, unknown>;

const isRecord = (node: unknown): node is JsonNode => node !== null && typeof node === "object";

/** Every property name in a JSON Schema, at any depth. */
function propertyNames(node: unknown, found: Set<string> = new Set()): Set<string> {
  if (Array.isArray(node)) {
    for (const child of node) propertyNames(child, found);
    return found;
  }
  if (!isRecord(node)) return found;
  const properties = node["properties"];
  if (properties !== null && typeof properties === "object") {
    for (const name of Object.keys(properties)) found.add(name);
  }
  for (const value of Object.values(node)) propertyNames(value, found);
  return found;
}

/**
 * Two yes/no flags whose names contain "address" but hold no address: they say a P.O. Box is a
 * demo one (WP3-T5). Allowed by name here, and the test below proves each is a boolean wherever
 * it appears, so a real address can never travel under either name.
 */
const DEMO_ADDRESS_FLAGS: ReadonlySet<string> = new Set(["demoAddress", "addressIsDemo"]);

function identityFields(schema: z.ZodType): string[] {
  const json = z.toJSONSchema(schema, { unrepresentable: "any", io: "output" });
  return [...propertyNames(json)].filter((name) => {
    if (AVATAR_FIELD_NAMES.has(name) || DEMO_ADDRESS_FLAGS.has(name)) return false;
    const plain = name.replaceAll("_", "").toLowerCase();
    return REAL_IDENTITY_FIELD_PATTERNS.some((pattern) => pattern.test(plain));
  });
}

const schemasOf = (exports: Record<string, unknown>): [string, z.ZodType][] =>
  Object.entries(exports).filter(
    (entry): entry is [string, z.ZodType] =>
      entry[0].endsWith("Schema") && entry[1] instanceof z.ZodType,
  );

describe("business-facing schemas name the avatar, never the person", () => {
  for (const [module, exports] of Object.entries(BUSINESS_FACING_MODULES)) {
    const schemas = schemasOf(exports);

    it(`${module} exports schemas to check`, () => {
      expect(schemas.length).toBeGreaterThan(0);
    });

    for (const [name, schema] of schemas) {
      it(`${module} ${name}`, () => {
        expect(identityFields(schema)).toEqual([]);
      });
    }
  }

  it("the check catches a real-identity field, nested or not", () => {
    const leaky = z.object({
      redemption: z.object({ voucherId: z.string(), holder: z.object({ email: z.string() }) }),
      display_name: z.string(),
      userId: z.string(),
    });
    expect(identityFields(leaky).sort()).toEqual(["display_name", "email", "userId"]);
  });

  it("the demo-address flags are booleans, never an address", () => {
    expect(holdingHandover.holdingClaimViewSchema.shape.demoAddress).toBeInstanceOf(z.ZodBoolean);
    expect(holdingHandover.studioHandoverSchema.shape.addressIsDemo).toBeInstanceOf(z.ZodBoolean);
  });

  it("the avatar shape itself passes", () => {
    expect(identityFields(z.object({ member: businessFacingMemberSchema }))).toEqual([]);
  });
});

describe("toBusinessFacingMember", () => {
  const avatar: Avatar = {
    name: "Brave Otter",
    email: { state: "issued", value: "braveotter@yourtal.gaiada.com", simulated: false },
    phone: { state: "issued", value: "+61491570110", simulated: true },
    poBox: { state: "not_issued" },
    regenerations: { remaining: 3, resetsAt: null },
  };

  it("passes the avatar's name and real issued handles, and nothing simulated", () => {
    expect(toBusinessFacingMember(avatar)).toEqual({
      avatarName: "Brave Otter",
      avatarEmail: "braveotter@yourtal.gaiada.com",
      avatarPhone: null,
      avatarPoBox: null,
    });
  });

  it("produces exactly the business-facing shape, with no extra keys", () => {
    expect(businessFacingMemberSchema.parse(toBusinessFacingMember(avatar))).toBeTruthy();
    expect(Object.keys(toBusinessFacingMember(avatar)).sort()).toEqual(
      [...AVATAR_FIELD_NAMES].sort(),
    );
  });
});
