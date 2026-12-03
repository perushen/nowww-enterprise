/**
 * The agent tool contract.
 *
 * Noah is a concierge, not an operator. It may look things up, explain options and
 * prepare a quote; it may not invent a product, set a price, decide who is
 * approved, move an order along or spend money. Before this file those limits
 * lived in the shape of one endpoint's code, which meant they held only as long as
 * nobody added a second endpoint.
 *
 * A tool declares, in one place and in types:
 *
 *   - its arguments, validated rather than coerced, so a malformed call is refused
 *     instead of being interpreted generously;
 *   - who may call it, checked against a verified session and never against
 *     anything the caller or the model asserts;
 *   - whether it is read-only or consequential — and a consequential tool needs
 *     the caller's explicit confirmation *and* names the audit event it leaves
 *     behind, so "a person agreed to this" is a fact on the record;
 *   - what it discloses, which a test enumerates the registry to enforce: no
 *     handover code, phone number, email address or precise address may leave
 *     through a tool, whoever asks.
 *
 * The registry is plain functions. It works with no model configured at all, which
 * is what makes the deterministic fallback real rather than aspirational: if the
 * concierge is unavailable, every one of these paths still answers.
 */

import type { Identity } from "@/lib/auth/identity";

/** Roles as they appear on a verified session. */
 type ToolRole = "USER" | "VENDOR" | "DRIVER" | "ADMIN" | "ANONYMOUS";

 type ToolFailure = { ok: false; reason: string; status: number };
 type ToolSuccess<T> = { ok: true; data: T };
 type ToolResult<T = unknown> = ToolSuccess<T> | ToolFailure;

export const fail = (reason: string, status = 400): ToolFailure => ({ ok: false, reason, status });
export const ok = <T>(data: T): ToolSuccess<T> => ({ ok: true, data });

/**
 * What a tool is allowed to hand back.
 *
 * Declared per tool rather than assumed, so a new tool has to say what it exposes
 * and a reviewer can see it without reading the implementation.
 */
 type Disclosure =
  /** Public catalogue data: merchants, products, prices. */
  | "PUBLIC_CATALOGUE"
  /** Data belonging to the caller, and only the caller. */
  | "OWN_RECORDS"
  /** A coarse area name, never coordinates or a street address. */
  | "AREA_ONLY"
  /** Prices and fares the server computed. */
  | "SERVER_PRICING";

export type ToolDefinition<Args, Data> = {
  name: string;
  /** One sentence, written for the model and readable by a person. */
  description: string;
  /** Who may call it. ANONYMOUS means no session is required. */
  allowedRoles: ToolRole[];
  /**
   * False for anything that changes state, takes money or creates an obligation.
   * A consequential tool refuses without `confirmed: true` from the caller.
   */
  readOnly: boolean;
  /** The audit event a consequential tool writes. Required when readOnly is false. */
  auditEvent?: string;
  discloses: Disclosure[];
  /** Human-readable argument documentation, part of the manifest. */
  args: Record<string, string>;
  /** Validate and narrow. Throws with a message the caller is shown. */
  parse: (raw: unknown) => Args;
  run: (args: Args, context: ToolContext) => Promise<ToolResult<Data>>;
};

 type ToolContext = {
  /** Null for an anonymous caller. Never fabricated, never taken from a header. */
  identity: Identity | null;
  /** True only when the caller said yes to this specific action. */
  confirmed: boolean;
  /** Server-derived, authenticated action identity. Never forwarded from tool arguments. */
  operationId?: string;
};

// ----------------------------------------------------------------- validation

/**
 * Small explicit validators rather than a schema library.
 *
 * The point is not brevity: it is that every field states its own bounds at the
 * place it is read, and an unknown field is not silently accepted.
 */

export function asObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Arguments must be an object");
  return raw as Record<string, unknown>;
}

export function requireString(source: Record<string, unknown>, key: string, max = 200) {
  const value = source[key];
  if (typeof value !== "string" || !value.trim()) throw new Error(`${key} is required`);
  if (value.length > max) throw new Error(`${key} must be ${max} characters or fewer`);
  return value.trim();
}

export function optionalString(source: Record<string, unknown>, key: string, max = 200) {
  const value = source[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw new Error(`${key} must be text`);
  if (value.length > max) throw new Error(`${key} must be ${max} characters or fewer`);
  return value.trim();
}

export function optionalInteger(source: Record<string, unknown>, key: string, min: number, max: number) {
  const value = source[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value)) throw new Error(`${key} must be a whole number`);
  if (value < min || value > max) throw new Error(`${key} must be between ${min} and ${max}`);
  return value;
}

export function oneOf<T extends string>(source: Record<string, unknown>, key: string, allowed: readonly T[]): T | undefined {
  const value = source[key];
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    throw new Error(`${key} must be one of: ${allowed.join(", ")}`);
  }
  return value as T;
}

/** Reject keys nobody declared, so a typo is an error rather than a silent default. */
export function rejectUnknown(source: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(source).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`Unexpected argument: ${unknown[0]}`);
}

// ------------------------------------------------------------------ dispatch

export type Registry = Record<string, ToolDefinition<unknown, unknown>>;

export function roleOf(identity: Identity | null): ToolRole {
  return identity ? identity.role : "ANONYMOUS";
}

/**
 * Invoke one tool.
 *
 * The order of these checks is the whole design. Existence first, because an
 * unknown name must not reveal anything about permissions. Then permission,
 * because an unauthorised caller must not get argument feedback that maps the
 * surface. Then confirmation, before any argument is even parsed, so a
 * consequential call cannot happen as a side effect of validation. Arguments last.
 */
export async function invokeTool(
  registry: Registry,
  name: unknown,
  rawArgs: unknown,
  context: ToolContext,
): Promise<ToolResult> {
  if (typeof name !== "string" || !Object.prototype.hasOwnProperty.call(registry, name)) {
    // Allow-list, not a deny-list: anything not declared here does not exist.
    return fail("Unknown tool", 404);
  }
  const tool = registry[name];

  const role = roleOf(context.identity);
  if (!tool.allowedRoles.includes(role)) {
    return fail(
      role === "ANONYMOUS" ? "Sign in to use this." : "This account cannot use this tool.",
      role === "ANONYMOUS" ? 401 : 403,
    );
  }

  if (!tool.readOnly && !context.confirmed) {
    return fail("This needs your explicit confirmation before it can run.", 428);
  }

  let args: unknown;
  try {
    args = tool.parse(rawArgs ?? {});
  } catch (error) {
    return fail(error instanceof Error ? error.message : "Invalid arguments", 400);
  }

  return tool.run(args, context);
}

/** What the concierge is told it can do. Never the implementations. */
export function manifest(registry: Registry, identity: Identity | null) {
  const role = roleOf(identity);
  return Object.values(registry)
    .filter((tool) => tool.allowedRoles.includes(role))
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      args: tool.args,
      readOnly: tool.readOnly,
      // Stated to the caller so a client can show a confirmation step rather than
      // discovering the 428 by trying.
      needsConfirmation: !tool.readOnly,
      discloses: tool.discloses,
    }));
}
