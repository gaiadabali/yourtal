"use server";

import * as z from "zod";
import { apiFetch } from "@/lib/api/api-fetch";
import type { StaffActionResult } from "./spambank-staff-actions";

/**
 * `POST /api/staff/spambank/blocks/:domain/decision` (`ops` decides; the API refuses anyone else and
 * records the reason). `204` on success; the page re-reads afterwards.
 */
export async function decideBlockAction(
  domain: string,
  outcome: "lift" | "uphold",
  reason: string,
): Promise<StaffActionResult> {
  const trimmed = reason.trim();
  if (trimmed.length < 5 || trimmed.length > 500) {
    return {
      ok: false,
      error: {
        kind: "http",
        status: 400,
        code: "invalid_request",
        message: "the reason must be 5 to 500 characters",
      },
    };
  }
  const result = await apiFetch(
    `/api/staff/spambank/blocks/${encodeURIComponent(domain)}/decision`,
    z.undefined(),
    { method: "POST", body: { outcome, reason: trimmed } },
  );
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
