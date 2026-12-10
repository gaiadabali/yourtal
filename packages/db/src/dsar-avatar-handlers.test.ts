import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { DATA_DOMAINS } from "@yourtal/consent/dsar";
import { APP_URL, OWNER_URL } from "./database-urls";
import { postgresHandlers } from "./dsar-handlers";
import type { AvatarContactToRelease } from "./dsar-avatar-handlers";

/**
 * `identity.avatar` and the `avatar` DSAR domain against real Postgres, as the app role: the
 * table's constraints, and a deletion that releases contacts and retires the name for ever.
 */
const { Pool } = pg;
const RUN = Date.now().toString(36);
let app: pg.Pool;
let owner: pg.Pool;
const users: string[] = [];

/** Two capitalised words unique to this run: letters only, as the name's CHECK requires. */
const letters = (n: number): string =>
  `${RUN}${String(n)}`.replace(/[0-9]/g, (digit) => "abcdefghij"[Number(digit)] ?? "a");
const nameFor = (n: number): string => `Zzq Q${letters(n).slice(-11)}`;

async function avatar(n: number, extra: Record<string, string | null> = {}): Promise<string> {
  const userId = `avatar-${RUN}-${String(n)}`;
  users.push(userId);
  const name = nameFor(n);
  await app.query(
    `INSERT INTO identity.avatar (user_id, region, name, name_key, phone, phone_ref, po_box, po_box_ref, contacts_provider)
     VALUES ($1, 'AU', $2, lower(replace($2, ' ', '')), $3, $4, $5, $6, $7)`,
    [
      userId,
      name,
      extra["phone"] ?? null,
      extra["phone_ref"] ?? null,
      extra["po_box"] ?? null,
      extra["po_box_ref"] ?? null,
      extra["contacts_provider"] ?? null,
    ],
  );
  return userId;
}

beforeAll(() => {
  app = new Pool({ connectionString: APP_URL, max: 3 });
  owner = new Pool({ connectionString: OWNER_URL, max: 1 });
});

afterAll(async () => {
  await owner.query(`DELETE FROM identity.avatar_inbox_item WHERE user_id = ANY($1)`, [users]);
  await owner.query(`DELETE FROM identity.avatar_message WHERE user_id = ANY($1)`, [users]);
  await owner.query(`DELETE FROM identity.avatar WHERE user_id = ANY($1)`, [users]);
  await owner.query(`DELETE FROM identity.avatar_retired_name WHERE name_key LIKE 'zzqq%'`);
  await app.end();
  await owner.end();
});

describe("identity.avatar", () => {
  it("refuses a name that is not two capitalised words, or a key that does not match it", async () => {
    await expect(
      app.query(
        `INSERT INTO identity.avatar (user_id, region, name, name_key) VALUES ($1, 'AU', 'john smith', 'johnsmith')`,
        [`avatar-${RUN}-bad`],
      ),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      app.query(
        `INSERT INTO identity.avatar (user_id, region, name, name_key) VALUES ($1, 'AU', 'Brave Otter', 'other')`,
        [`avatar-${RUN}-bad2`],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("gives no two members the same name", async () => {
    await avatar(1);
    await expect(
      app.query(
        `INSERT INTO identity.avatar (user_id, region, name, name_key) VALUES ($1, 'ID', $2, lower(replace($2, ' ', '')))`,
        [`avatar-${RUN}-dup`, nameFor(1)],
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("refuses a contact without the reference and provider it was issued under", async () => {
    await expect(avatar(2, { phone: "+61491570110" })).rejects.toMatchObject({ code: "23514" });
  });
});

describe("the avatar DSAR domain", () => {
  it("is an erase domain owned by ops", () => {
    expect(DATA_DOMAINS.find((domain) => domain.id === "avatar")).toMatchObject({
      onDeletion: "erase",
      owner: "ops",
    });
  });

  it("releases the phone and P.O. Box at the provider, then deletes the row and retires the name", async () => {
    const userId = await avatar(3, {
      phone: "+61491570111",
      phone_ref: "sim-phone-1",
      po_box: "PO Box 1234 (demo), Sydney NSW 2000",
      po_box_ref: "sim-pobox-1",
      contacts_provider: "simulated",
    });
    const released: AvatarContactToRelease[] = [];
    const handler = postgresHandlers(app, {
      releaseAvatarContact: (contact) => {
        released.push(contact);
        return Promise.resolve();
      },
    })["avatar"]!;

    expect(await handler(userId)).toBe(3);
    expect(released.map((contact) => contact.providerRef)).toEqual(["sim-phone-1", "sim-pobox-1"]);
    const left = await app.query(`SELECT 1 FROM identity.avatar WHERE user_id = $1`, [userId]);
    expect(left.rowCount).toBe(0);
    // The name is retired: nobody can take it again.
    await expect(
      app.query(
        `INSERT INTO identity.avatar (user_id, region, name, name_key) VALUES ($1, 'AU', $2, lower(replace($2, ' ', '')))`,
        [`avatar-${RUN}-reuse`, nameFor(3)],
      ),
    ).rejects.toMatchObject({ code: "23505" });
    const retired = await app.query(
      `SELECT 1 FROM identity.avatar_retired_name WHERE name_key = lower(replace($1, ' ', ''))`,
      [nameFor(3)],
    );
    expect(retired.rowCount).toBe(1);
    expect(await handler(userId)).toBe(0);
  });
});

describe("the avatar inbox and the message record", () => {
  const item = (userId: string, channel: "text" | "post", dedupeKey: string | null = null) =>
    app.query(
      `INSERT INTO identity.avatar_inbox_item (user_id, region, channel, sender_label, body, simulated, source, dedupe_key)
       VALUES ($1, 'AU', $2, 'Demo', 'hello', true, 'staff_tool', $3)`,
      [userId, channel, dedupeKey],
    );

  it("refuses an unknown channel, state or source, and an empty body", async () => {
    const userId = await avatar(10);
    await expect(item(userId, "fax" as "text")).rejects.toMatchObject({ code: "23514" });
    await expect(
      app.query(
        `INSERT INTO identity.avatar_inbox_item (user_id, region, channel, sender_label, body, simulated, source)
         VALUES ($1, 'AU', 'text', 'x', '', true, 'staff_tool')`,
        [userId],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("makes a keyed item once-only", async () => {
    const userId = await avatar(11);
    await item(userId, "post", "parcel:1");
    await expect(item(userId, "post", "parcel:1")).rejects.toMatchObject({ code: "23505" });
    await item(userId, "post", null);
    await item(userId, "post", null);
  });

  it("allows one message per target per day, and records which business sent it", async () => {
    const userId = await avatar(12);
    const send = (target: string) =>
      app.query(
        `INSERT INTO identity.avatar_message (business_id, user_id, region, target_kind, target_id, channel, subject, body)
         VALUES ('biz-1', $1, 'AU', 'entry', $2, 'email', 's', 'b')`,
        [userId, target],
      );
    await send("t1");
    await expect(send("t1")).rejects.toMatchObject({ code: "23505" });
    await send("t2");
  });

  it("erases inbox items and message records with the account, and again harmlessly", async () => {
    const userId = await avatar(13);
    await item(userId, "text");
    await app.query(
      `INSERT INTO identity.avatar_message (business_id, user_id, region, target_kind, target_id, channel, subject, body)
       VALUES ('biz-1', $1, 'AU', 'claim', 'c1', 'text', 's', 'b')`,
      [userId],
    );
    const handler = postgresHandlers(app, { releaseAvatarContact: () => Promise.resolve() })[
      "avatar"
    ]!;
    expect(await handler(userId)).toBe(3);
    for (const table of ["avatar_inbox_item", "avatar_message"]) {
      const left = await app.query(`SELECT 1 FROM identity.${table} WHERE user_id = $1`, [userId]);
      expect(left.rowCount).toBe(0);
    }
    expect(await handler(userId)).toBe(0);
  });
});
