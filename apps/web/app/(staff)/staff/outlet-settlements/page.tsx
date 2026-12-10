import { outletSettlementStateSchema } from "@yourtal/contracts/reward/outlet-settlement";
import { requireStaffSession } from "@/features/staff/staff-session";
import { listStaffOutletSettlements } from "@/features/staff/outlet-settlements/staff-outlet-settlements-data";
import { StaffOutletSettlementsScreen } from "@/features/staff/outlet-settlements/staff-outlet-settlements-screen";

export const dynamic = "force-dynamic";

export interface StaffOutletSettlementsPageProps {
  readonly searchParams: Promise<{ state?: string }>;
}

/** `/staff/outlet-settlements` (WP2-T5): finance's settlement queue, optionally narrowed to one state. */
export default async function StaffOutletSettlementsPage({
  searchParams,
}: StaffOutletSettlementsPageProps) {
  await requireStaffSession();
  const params = await searchParams;
  const parsed = outletSettlementStateSchema.safeParse(params.state);
  const state = parsed.success ? parsed.data : undefined;
  const data = await listStaffOutletSettlements(state);
  // Keyed on the filter so a changed filter starts from the fresh list, not the old row state.
  return (
    <StaffOutletSettlementsScreen key={state ?? "all"} rows={data.settlements} state={state} />
  );
}
