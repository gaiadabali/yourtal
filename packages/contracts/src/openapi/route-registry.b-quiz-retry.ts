import {
  FORBIDDEN,
  NEST_DEFAULT_ERROR_SCHEMA,
  PDP_UNAVAILABLE,
  nestDefaultError,
  ref,
  type RouteDefinition,
  type RoutePathParam,
} from "./route-registry-shared";

/**
 * Area B's retry routes (`apps/api/src/modules/watch/retry/quiz-retry.controller.ts`,
 * owner decision 2026-12-04), beside route-registry.b.ts's watch routes.
 */
const SESSION_ID_PARAM: RoutePathParam = {
  name: "sessionId",
  description: "A completed, paid watch session on per_question terms.",
  schema: { type: "string", format: "uuid" },
};

const ATTEMPT_ID_PARAM: RoutePathParam = {
  name: "attemptId",
  description: "The retry attempt being submitted (QuizRetryStarted.attemptId).",
  schema: { type: "string", format: "uuid" },
};

const NO_RETRIES = nestDefaultError(
  404,
  "No such watch session belonging to this caller, its terms no longer exist, or retries do " +
    "not apply to it (not per_question, not completed, or never paid).",
);

const ACCOUNT_REFUSAL = {
  status: 403,
  description:
    "A PDP denial (ErrorResponse); a teen's quiet hours (`teen_quiet_hours`); or the identity " +
    "check (`identity_check_required`, with the steps still `missing`).",
  documented: true,
  schema: {
    anyOf: [
      ref("ErrorResponse"),
      NEST_DEFAULT_ERROR_SCHEMA,
      {
        type: "object",
        properties: {
          code: { type: "string", enum: ["teen_quiet_hours", "identity_check_required"] },
          message: { type: "string" },
          missing: { type: "array", items: { type: "string" } },
        },
        required: ["code", "message"],
      },
    ],
  },
} as const;

export const QUIZ_RETRY_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/watch/sessions/{sessionId}/retries",
    summary: "Where this session's question retries stand",
    tags: ["watch"],
    pathParams: [SESSION_ID_PARAM],
    successStatus: 200,
    successDescription:
      "First and best score, points earned for the questions so far, the window, and whether a retry may start now.",
    successSchema: ref("QuizRetryStatus"),
    errors: [NO_RETRIES, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/watch/sessions/{sessionId}/retries",
    summary: "Open a question retry (or get back the one still open)",
    tags: ["watch"],
    pathParams: [SESSION_ID_PARAM],
    successStatus: 201,
    successDescription:
      "The open attempt: fresh questions first, options shuffled for it, answer-free.",
    successSchema: ref("QuizRetryStarted"),
    errors: [
      NO_RETRIES,
      ACCOUNT_REFUSAL,
      {
        status: 409,
        description:
          "`retry_not_allowed`: the region's retry policy refuses a retry now (off, window " +
          "closed, already perfect, cooling down, daily cap, rewatch required, campaign not " +
          "live); `status` says which. `retry_unavailable`: the bank cannot supply a full retry.",
        documented: true,
        schema: {
          type: "object",
          properties: {
            code: { type: "string", enum: ["retry_not_allowed", "retry_unavailable"] },
            message: { type: "string" },
            status: ref("QuizRetryStatus"),
          },
          required: ["code", "message"],
        },
      },
      PDP_UNAVAILABLE,
    ],
  },
  {
    method: "post",
    path: "/api/watch/sessions/{sessionId}/retries/{attemptId}/submit",
    summary: "Submit a question retry once, for its score",
    tags: ["watch"],
    pathParams: [SESSION_ID_PARAM, ATTEMPT_ID_PARAM],
    requestBody: {
      description: "Every answer of the attempt, sent together.",
      schema: ref("QuizRetrySubmit"),
    },
    successStatus: 201,
    successDescription:
      "The score, the best score now and the points this retry added (only the difference " +
      "over the best already paid). A repeat answers the same result; an attempt that ran out " +
      "scores 0. Never which answers were right.",
    successSchema: ref("QuizRetryResult"),
    errors: [
      nestDefaultError(400, "The body is not a list of answers."),
      nestDefaultError(404, "No such retry on this caller's session, or retries do not apply."),
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
];
