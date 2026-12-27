import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../../shared/const.js";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { withUserDb } from "./userScope";
import { recordErrorEvent } from "./errorEvents";
import { sanitizeTrpcMessage, categoryForTrpcCode } from "./safeErrors";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    // Never leak stack traces or internal details to the client. The message
    // has already been sanitized in the middleware below; this is a final guard.
    const safeMessage =
      error instanceof TRPCError
        ? sanitizeTrpcMessage(error.code, error.message)
        : "Something went wrong while processing your request. Please try again.";
    return {
      ...shape,
      message: safeMessage,
      data: {
        ...shape.data,
        code: error.code,
        httpStatus: shape.data?.httpStatus,
      },
    };
  },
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

/**
 * Centralized, user-safe error boundary for every procedure. Unexpected
 * exceptions are logged with their full cause and replaced with a generic
 * message; expected TRPCError messages are sanitized so no technical detail
 * reaches the client.
 */
const safeErrorBoundary = t.middleware(async ({ ctx, next, path }) => {
  try {
    return await next();
  } catch (err) {
    if (err instanceof TRPCError) {
      const sanitized = sanitizeTrpcMessage(err.code, err.message);
      if (sanitized !== err.message) {
        throw new TRPCError({ code: err.code, message: sanitized, cause: err });
      }
      throw err;
    }
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error ? err.stack ?? null : null;
    void recordErrorEvent({
      level: "error",
      message,
      stack,
      route: path ? `/api/trpc/${path}` : "/api/trpc",
      requestId: ctx?.requestId ?? null,
      userId: ctx?.user?.id ?? null,
      metadata: { code: "INTERNAL_SERVER_ERROR", category: categoryForTrpcCode("INTERNAL_SERVER_ERROR") },
    });
    console.error("[trpc]", path, "INTERNAL_SERVER_ERROR", message);
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Something went wrong while processing your request. Please try again.",
      cause: err,
    });
  }
});

const baseProcedure = t.procedure.use(withUserDatabase).use(safeErrorBoundary);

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
