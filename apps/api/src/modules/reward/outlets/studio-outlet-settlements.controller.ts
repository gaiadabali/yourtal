import { Controller, Get, Inject, Param } from "@nestjs/common";
import type { StudioOutletSettlements } from "@yourtal/contracts/reward/outlet-settlement";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { PARTNER_OUTLETS } from "../reward.tokens";
import { OutletSettlementService } from "./outlet-settlements";

/**
 * WP2-T5: a business's own outlet settlements, in Studio (`/studio/outlets`). The business is the
 * `:tenantId` the guard has matched to the caller's membership, so another business's settlements
 * are unreachable. Owner and admin only (`partner_outlet.yaml`, `view_settlements`).
 */
@Controller("api/:tenantId/studio/outlet-settlements")
export class StudioOutletSettlementsController {
  constructor(
    private readonly settlements: OutletSettlementService,
    @Inject(PARTNER_OUTLETS) private readonly enabled: boolean,
  ) {}

  @NotValueMoving("A read.")
  @Authorize({ kind: "partner_outlet", action: "view_settlements" })
  @Get()
  async list(@Param("tenantId") tenantId: string): Promise<StudioOutletSettlements> {
    if (!this.enabled) return { available: false, accountNeeded: false, settlements: [] };
    const settlements = await this.settlements.listForBusiness(tenantId);
    return {
      available: true,
      accountNeeded: settlements.some((s) => s.state === "account_needed"),
      settlements,
    };
  }
}
