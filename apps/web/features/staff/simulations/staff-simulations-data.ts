import "server-only";
import { forbidden } from "next/navigation";
import {
  staffSimulationsSchema,
  type StaffSimulations,
} from "@yourtal/contracts/staff/simulations";
import { apiFetch } from "@/lib/api/api-fetch";

/** `GET /api/staff/simulations`: every simulated leg, its switch and mode. A 403 is a real 403, not a 500. */
export async function getStaffSimulations(): Promise<StaffSimulations> {
  const result = await apiFetch("/api/staff/simulations", staffSimulationsSchema);
  if (result.ok) return result.data;
  if (result.error.kind === "http" && result.error.status === 403) forbidden();
  throw new Error(`Could not load the simulations: ${result.error.message}`);
}
