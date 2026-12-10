import { AVATAR_REGENERATIONS_PER_DAY } from "@yourtal/contracts/avatar/avatar";
import type { Avatar, AvatarContact } from "@yourtal/contracts/avatar/avatar";
import { generateAvatarName } from "./naming/avatar-name";
import type { RandomInt } from "./naming/avatar-name";
import type {
  AvatarContactProvider,
  AvatarRegion,
  ContactIssue,
} from "./contacts/avatar-contact-provider";
import type {
  AvatarRecord,
  AvatarStore,
  IssuedContacts,
  RegenWindow,
} from "./persistence/avatar.store";

/** The member, as the layer above has authenticated them. */
export interface AvatarPerson {
  readonly userId: string;
  readonly region: AvatarRegion;
  /** A principal with no adult age band (a legacy account) gets a name but no contacts; Spambank and the issued contacts are adults only. */
  readonly adult: boolean;
  /** An account on hold keeps what it has but is issued nothing new. */
  readonly onHold: boolean;
}

export type RegenerateOutcome =
  | { readonly ok: true; readonly avatar: Avatar }
  | { readonly ok: false; readonly code: "avatar_regeneration_limit"; readonly resetsAt: string };

/**
 * Provider ids whose contacts are real (a phone that rings, a box mail reaches). Empty today:
 * every provider is simulated. A future vendor provider must be added here on purpose, in the
 * same change that contracts it; nothing is real by default.
 */
export const REAL_CONTACT_PROVIDER_IDS: ReadonlySet<string> = new Set<string>();

/**
 * Fails closed: a stored contact (or an inbox item that reached it) is demo unless its provider is
 * on the explicit real list, so a provider id nobody thought about can never put a made-up contact
 * in front of a business. The one place this rule lives: the avatar card and the inbox both use it.
 */
export function isSimulatedContactProvider(providerId: string | null): boolean {
  return !(providerId !== null && REAL_CONTACT_PROVIDER_IDS.has(providerId));
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Plain pairs tried before a two-digit number is added, then numbered tries. */
const PLAIN_TRIES = 10;
const NUMBERED_TRIES = 20;

export interface AvatarServiceDeps {
  readonly store: AvatarStore;
  readonly provider: AvatarContactProvider;
  readonly now?: () => Date;
  readonly random?: RandomInt;
}

/** A window that has run its 24 hours no longer counts. */
function liveWindow(record: AvatarRecord, now: Date): RegenWindow {
  const started = record.regenWindowStartedAt;
  if (started === null || now.getTime() - started.getTime() >= DAY_MS) {
    return { startedAt: null, count: 0 };
  }
  return { startedAt: started, count: record.regenCount };
}

export class AvatarService {
  private readonly now: () => Date;

  constructor(private readonly deps: AvatarServiceDeps) {
    this.now = deps.now ?? (() => new Date());
  }

  private nameAttempt(attempt: number): string {
    const random = this.deps.random;
    const suffix = attempt >= PLAIN_TRIES;
    return generateAvatarName(random === undefined ? { suffix } : { suffix, random });
  }

  /** The member's avatar, made on first call (registration, or the first read for older accounts). */
  async ensure(person: AvatarPerson): Promise<AvatarRecord> {
    let record = await this.deps.store.find(person.userId);
    for (let attempt = 0; record === null && attempt < PLAIN_TRIES + NUMBERED_TRIES; attempt += 1) {
      const inserted = await this.deps.store.insert(
        person.userId,
        person.region,
        this.nameAttempt(attempt),
      );
      if (inserted !== "name_taken") record = inserted;
    }
    if (record === null) throw new Error("avatar: no free name after every try");
    return this.provision(person, record);
  }

  /** Fills empty phone and P.O. Box slots from the provider, for adults in good standing only. */
  private async provision(person: AvatarPerson, record: AvatarRecord): Promise<AvatarRecord> {
    const { provider, store } = this.deps;
    if (!person.adult || person.onHold || provider.id === "off") return record;
    if (record.contactsProvider !== null && record.contactsProvider !== provider.id) return record;
    if (record.phone !== null && record.poBox !== null) return record;

    const request = { userId: person.userId, region: person.region, avatarName: record.name };
    const take = (issue: ContactIssue) => (issue.ok ? issue.contact : undefined);
    const phone = record.phone === null ? take(await provider.issuePhone(request)) : undefined;
    const poBox = record.poBox === null ? take(await provider.issuePoBox(request)) : undefined;
    if (phone === undefined && poBox === undefined) return record;

    const contacts: IssuedContacts = {
      provider: provider.id,
      ...(phone === undefined ? {} : { phone }),
      ...(poBox === undefined ? {} : { poBox }),
    };
    await store.setContacts(person.userId, contacts);
    const stored = (await store.find(person.userId)) ?? record;
    // A concurrent call filled the slot first: give our spare handle back rather than leak it.
    if (phone !== undefined && stored.phone !== phone.value) {
      await provider.release({ kind: "phone", providerRef: phone.providerRef });
    }
    if (poBox !== undefined && stored.poBox !== poBox.value) {
      await provider.release({ kind: "po_box", providerRef: poBox.providerRef });
    }
    return stored;
  }

  /** The member's stored avatar row, or null when they have none (nothing is made). */
  find(userId: string): Promise<AvatarRecord | null> {
    return this.deps.store.find(userId);
  }

  /**
   * The avatar's own address: the member's active Spambank mailbox, or null. Never the address the
   * member signed up with. Notices and business messages are mailed to this and nothing else.
   */
  emailOf(userId: string): Promise<string | null> {
    return this.deps.store.emailOf(userId);
  }

  /** What the member sees on their avatar card. */
  async view(person: AvatarPerson): Promise<Avatar> {
    return this.present(person, await this.ensure(person));
  }

  /** Another generated name, at most three times in 24 hours. The old name is retired for ever. */
  async regenerate(person: AvatarPerson): Promise<RegenerateOutcome> {
    for (let round = 0; round < 3; round += 1) {
      const record = await this.ensure(person);
      const now = this.now();
      const window = liveWindow(record, now);
      if (window.count >= AVATAR_REGENERATIONS_PER_DAY && window.startedAt !== null) {
        const resetsAt = new Date(window.startedAt.getTime() + DAY_MS).toISOString();
        return { ok: false, code: "avatar_regeneration_limit", resetsAt };
      }
      const expected = { startedAt: record.regenWindowStartedAt, count: record.regenCount };
      const next = { startedAt: window.startedAt ?? now, count: window.count + 1 };
      for (let attempt = 0; attempt < PLAIN_TRIES + NUMBERED_TRIES; attempt += 1) {
        const name = this.nameAttempt(attempt);
        if (name === record.name) continue;
        const renamed = await this.deps.store.rename(person.userId, name, expected, next);
        if (renamed === "renamed") {
          return {
            ok: true,
            avatar: await this.present(person, { ...record, name, ...windowOf(next) }),
          };
        }
        if (renamed === "stale") break;
      }
    }
    throw new Error("avatar: the name could not be changed");
  }

  private async present(person: AvatarPerson, record: AvatarRecord): Promise<Avatar> {
    const window = liveWindow(record, this.now());
    const simulated = isSimulatedContactProvider(record.contactsProvider);
    const slot = (value: string | null): AvatarContact => {
      if (!person.adult) return { state: "not_allowed" };
      return value === null ? { state: "not_issued" } : { state: "issued", value, simulated };
    };
    const email = person.adult ? await this.deps.store.emailOf(person.userId) : null;
    return {
      name: record.name,
      email:
        email !== null
          ? { state: "issued", value: email, simulated: false }
          : person.adult
            ? { state: "not_issued" }
            : { state: "not_allowed" },
      phone: slot(record.phone),
      poBox: slot(record.poBox),
      regenerations: {
        remaining: AVATAR_REGENERATIONS_PER_DAY - window.count,
        resetsAt:
          window.startedAt === null
            ? null
            : new Date(window.startedAt.getTime() + DAY_MS).toISOString(),
      },
    };
  }
}

const windowOf = (window: RegenWindow) => ({
  regenWindowStartedAt: window.startedAt,
  regenCount: window.count,
});
