import type { FastifyRequest } from "fastify";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A uuid path param, or "" (which no row matches) when absent or malformed. */
export function offerParam(request: { params: unknown }, name: string): string {
  const params = request.params;
  if (typeof params !== "object" || params === null) return "";
  const value: unknown = Reflect.get(params, name);
  return typeof value === "string" && UUID.test(value) ? value : "";
}

export const isUuid = (value: string): boolean => UUID.test(value);

export type { FastifyRequest };
