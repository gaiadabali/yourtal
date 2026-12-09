import { type Result, err, ok } from "neverthrow";
import { type BoundaryFailure, FaultEngine, failureFor } from "../fault-engine";
import type { FaultPlan } from "../faults";
import type { DriverMode } from "../driver-mode";
import { refuseLiveDriver } from "../live-driver";

/**
 * The YORTI website assistant's model call (docs/32), as the registry sees it.
 *
 * The live call is a token stream that must be cut the moment the visitor leaves or the output guard stops it,
 * so it lives with the stream in `apps/api/src/modules/assistant/core/llm.ts`, which reads only
 * `YT_ASSISTANT_OPENROUTER_API_KEY`. This row exists so the boundary is enumerable: its mode variable, its
 * credential, the staging exemption and the unhappy-path table all know about it. Building it `live` through
 * `createDrivers` is refused, the same way as every boundary whose live driver is not built here.
 */

export interface YortiAssistantDriver {
  readonly mode: DriverMode;
  /** One answer, whole. The simulator answers without a network call; no model is reached. */
  answer(question: string): Promise<Result<{ readonly text: string }, BoundaryFailure>>;
}

export const SIMULATED_YORTI_ANSWER = "Simulated answer: no model was called.";

export function createSimulatedYortiAssistant(faultPlan?: FaultPlan): YortiAssistantDriver {
  const engine = new FaultEngine(faultPlan);
  return {
    mode: "simulated",
    answer() {
      const directive = engine.nextCall();
      return Promise.resolve(
        directive === "proceed"
          ? ok({ text: SIMULATED_YORTI_ANSWER })
          : err(failureFor("yorti_assistant", directive)),
      );
    },
  };
}

export function createYortiAssistantDriver(
  mode: DriverMode,
  faultPlan?: FaultPlan,
): YortiAssistantDriver {
  return mode === "simulated"
    ? createSimulatedYortiAssistant(faultPlan)
    : refuseLiveDriver("yorti_assistant");
}
