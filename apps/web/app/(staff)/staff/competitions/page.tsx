import * as z from "zod";
import { requireStaffSession } from "@/features/staff/staff-session";
import {
  getStaffCompetitionAudit,
  listStaffCompetitions,
} from "@/features/staff/competitions/staff-competitions-data";
import { StaffCompetitionsScreen } from "@/features/staff/competitions/staff-competitions-screen";

export const dynamic = "force-dynamic";

export interface StaffCompetitionsPageProps {
  readonly searchParams: Promise<{ competition?: string }>;
}

/** `/staff/competitions` (WP5-T4): the list, one competition's audit via `?competition=<id>`, permits, GOD's draw. */
export default async function StaffCompetitionsPage({ searchParams }: StaffCompetitionsPageProps) {
  const session = await requireStaffSession();
  const params = await searchParams;
  const selected = z.uuid().safeParse(params.competition);
  const [list, audit] = await Promise.all([
    listStaffCompetitions(),
    selected.success ? getStaffCompetitionAudit(selected.data) : Promise.resolve(undefined),
  ]);
  return <StaffCompetitionsScreen list={list} roles={session.roles} audit={audit} />;
}
