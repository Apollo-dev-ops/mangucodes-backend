import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../../shared/const.js";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { withUserDb } from "./userScope";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

/**
 * Carry the signed-in user into the database for Row Level Security. Owner
 * policies compare `userId` with `current_user_id()`, and that value only
 * exists inside this transaction. Public requests run without it, so they see
 * no owner-scoped rows.
 */
const withUserDatabase = t.middleware(async ({ ctx, next }) => {
  if (!ctx.user) return next();
  return withUserDb(ctx.user.id, () => next());
});

const baseProcedure = t.procedure.use(withUserDatabase);

export const router = t.router;
export const publicProcedure = baseProcedure;

const requireUser = t.middleware(async (opts) => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  if (ctx.user.deletedAt) {
    throw new TRPCError({ code: "FORBIDDEN", message: "This account has been deleted." });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = baseProcedure.use(requireUser);

export const verifiedProcedure = protectedProcedure.use(
  t.middleware(async ({ ctx, next }) => {
    const user = ctx.user;
    if (!user || !user.emailVerified) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Verify your email before this action." });
    }
    return next({ ctx: { ...ctx, user } });
  }),
);

const requireBot = t.middleware(async (opts) => {
  const { ctx, next } = opts;
  if (!ctx.bot) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: "Bot token required." });
  }
  if (!ctx.bot.enabled) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Bot is disabled." });
  }
  return next({ ctx: { ...ctx, bot: ctx.bot } });
});

export const botProcedure = baseProcedure.use(requireBot);

const requireActor = t.middleware(async (opts) => {
  const { ctx, next } = opts;
  if (!ctx.user && !ctx.bot) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  return next({ ctx });
});

export const actorProcedure = baseProcedure.use(requireActor);

export const adminProcedure = baseProcedure.use(
  t.middleware(async (opts) => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.deletedAt || ctx.user.role !== "admin") {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);
