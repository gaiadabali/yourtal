import type { Pool, PoolClient } from "pg";

/**
 * The SEND decision for a push: the person's stored choice for this category
 * (`me.notification_preference`) if there is one, otherwise on. Shared by the
 * user-facing notify jobs so each does not re-derive the same lookup. This
 * mirrors the settings page's default in `apps/api`'s `notification.repository.ts`.
 */
export async function isPushEnabledFor(
  client: Pool | PoolClient,
  userId: string,
  category: string,
): Promise<boolean> {
  const preference = await client.query<{ push_enabled: boolean }>(
    `SELECT push_enabled FROM me.notification_preference WHERE user_id = $1 AND category = $2`,
    [userId, category],
  );
  return preference.rows[0]?.push_enabled ?? true;
}
