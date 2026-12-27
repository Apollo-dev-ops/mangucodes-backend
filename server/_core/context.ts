import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { User } from "../../drizzle/schema";
import { sdk } from "./sdk";
import { getBotByToken } from "../bots";
import type { BotContext } from "../bots";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: User | null;
  bot: BotContext | null;
  requestId?: string | null;
};

export async function createContext(opts: CreateExpressContextOptions): Promise<TrpcContext> {
  let user: User | null = null;
  let bot: BotContext | null = null;

  const authHeader = opts.req.headers.authorization || opts.req.headers.Authorization;
  const bearer = typeof authHeader === "string" && authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : undefined;
  if (bearer && bearer.startsWith("bot_")) {
    bot = await getBotByToken(bearer);
  } else {
    try {
      user = await sdk.authenticateRequest(opts.req);
    } catch (error) {
      // Authentication is optional for public procedures.
      user = null;
    }
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
    bot,
    requestId: ((opts.req as { requestId?: string }).requestId) ?? null,
  };
}
