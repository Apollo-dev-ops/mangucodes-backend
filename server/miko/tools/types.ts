/**
 * Miko Application Tools
 *
 * Typed tool definitions with validation, auth, and rate limits.
 * Every tool Miko can call is registered here with a zod schema,
 * permission requirements, and a rate-limit policy.
 */

import { z } from "zod";

export type ToolContext = {
  userId: number;
  userRole: string;
  staffRole?: string;
};

export type ToolDefinition = {
  id: string;
  name: string;
  description: string;
  inputSchema: z.ZodType<any>;
  permissionClass: "A" | "B" | "C" | "D" | "E";
  requiresAuth: boolean;
  requiresConfirmation: boolean;
  adminOnly: boolean;
  rateLimit: { max: number; windowMs: number };
  handler: (ctx: ToolContext, input: any) => Promise<unknown>;
};

export type ToolResult<T = unknown> = {
  ok: boolean;
  data?: T;
  error?: string;
  rateLimited?: boolean;
  requiresConfirmation?: boolean;
};

export type ToolRegistry = Map<string, ToolDefinition>;