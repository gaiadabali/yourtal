import "server-only";
import { forbidden } from "next/navigation";
import { staffSenderBlocksSchema } from "@yourtal/contracts/spambank/reach";
import type { StaffSenderBlock } from "@yourtal/contracts/spambank/reach";
import { apiFetch } from "@/lib/api/api-fetch";

/**
 * `GET /api/staff/spambank/blocks`: the senders members shut out in the staff member's own region,
 * with any appeal. `null` when Spambank or pay to reach is off (404/503), so the page can say so.
 */
export async function listSpambankBlocks(): Promise<readonly StaffSenderBlock[] | null> {
  const result = await apiFetch("/api/staff/spambank/blocks", staffSenderBlocksSchema);
  if (result.ok) return result.data.items;
  if (result.error.kind === "http" && result.error.status === 403) forbidden();
  if (result.error.kind === "http" && [404, 503].includes(result.error.status)) return null;
  throw new Error(`Could not load the group blocks: ${result.error.message}`);
}
