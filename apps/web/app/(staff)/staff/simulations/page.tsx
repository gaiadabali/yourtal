import { getTranslations } from "next-intl/server";
import { requireStaffSession } from "@/features/staff/staff-session";
import { getStaffSimulations } from "@/features/staff/simulations/staff-simulations-data";
import { StaffSimulationsScreen } from "@/features/staff/simulations/staff-simulations-screen";

export const dynamic = "force-dynamic";

/** `/staff/simulations`: which money and vendor legs are simulated, and what each needs to go real. */
export default async function StaffSimulationsPage() {
  await requireStaffSession();
  const [t, data] = await Promise.all([
    getTranslations("staff.simulations"),
    getStaffSimulations(),
  ]);
  return <StaffSimulationsScreen data={data} t={t} />;
}
