import { Controller, Get, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import type { StaffSimulations } from "@yourtal/contracts/staff/simulations";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { StaffAction, setStaffAuditContext } from "../staff-action.decorator";
import { simulationRegister } from "./simulation-register";

/** The `platform_setting` key this route is; outside the region_setting.* exclusion. */
const SETTING_KEY = "staff.simulations";

/**
 * Staff > Simulations (WP1-T2): every simulated money or vendor leg, its switch, its mode and
 * what going real needs. Ops, finance and admin read it; support and members cannot.
 */
@Controller("api/staff/simulations")
export class StaffSimulationsController {
  @StaffAction("simulations.view")
  @Authorize({
    kind: "platform_setting",
    action: "view",
    idFrom: () => SETTING_KEY,
    attrsFrom: () => ({ key: SETTING_KEY }),
  })
  @NotValueMoving("A read.")
  @Get()
  list(@Req() request: FastifyRequest): StaffSimulations {
    setStaffAuditContext(request, { targetKind: "platform_setting", targetId: SETTING_KEY });
    return simulationRegister(process.env);
  }
}
