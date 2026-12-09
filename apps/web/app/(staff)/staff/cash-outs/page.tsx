import { getLocale, getTranslations } from "next-intl/server";
import { cashRequestStateSchema } from "@yourtal/contracts/reward/wallet-cash";
import { requireStaffSession } from "@/features/staff/staff-session";
import { listStaffCashOuts } from "@/features/staff/cash-outs/staff-cash-outs-data";
import {
  StaffCashOutsScreen,
  type CashOutsT,
} from "@/features/staff/cash-outs/staff-cash-outs-screen";

export const dynamic = "force-dynamic";

export interface StaffCashOutsPageProps {
  readonly searchParams: Promise<{ state?: string }>;
}

/** `/staff/cash-outs` (WP1-T8): finance's read-only cash-out queue, optionally narrowed to one request state. */
export default async function StaffCashOutsPage({ searchParams }: StaffCashOutsPageProps) {
  await requireStaffSession();
  const params = await searchParams;
  const parsed = cashRequestStateSchema.safeParse(params.state);
  const state = parsed.success ? parsed.data : undefined;
  const [t, locale, rows] = await Promise.all([
    getTranslations("staff.cashOuts"),
    getLocale(),
    listStaffCashOuts(state),
  ]);
  return <StaffCashOutsScreen rows={rows} state={state} locale={locale} t={t as CashOutsT} />;
}
