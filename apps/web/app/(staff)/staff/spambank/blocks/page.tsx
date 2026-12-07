import { requireStaffSession } from "@/features/staff/staff-session";
import { SpambankBlocksScreen } from "@/features/staff/spambank/spambank-blocks-screen";

export const dynamic = "force-dynamic";

/** `/staff/spambank/blocks`: senders members shut out, their appeals, and lift or uphold. */
export default async function StaffSpambankBlocksPage() {
  const session = await requireStaffSession();
  return <SpambankBlocksScreen session={session} />;
}
