import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../../shared/const.js";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { withUserDb } from "./userScope";
import { recordErrorEvent } from "./errorEvents";
import {
  sanitizeTrpcMessage,
  categoryForTrpcCode,
  errorShapeWithTaxonomy,
  tagErrorWithRequestId,
} from "./safeErrors";
import { IDEMPOTENCY_HEADER, idempotencyKeyFromHeader, withIdempotency } from "./idempotency";
import { redactForLog } from "./redact";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    // Sanitize the message one last time, and send the client the taxonomy
    // fields: category, retry rule and the correlation ID for this request.
    return errorShapeWithTaxonomy(shape, error);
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
  /**
   * tRPC v11 middleware `next()` returns a failed call as `{ ok: false,
   * error }`; it does not throw. Both forms go through this function, so the
   * boundary covers the resolver and the middlewares below it, including the
   * database/RLS layer.
   */
  const safeFailure = (err: unknown) => {
    // Attach the correlation ID before the formatter reads the error, so every
    // failure the client sees carries the same ID as the server logs.
    tagErrorWithRequestId(err, ctx?.requestId);

    if (err instanceof TRPCError) {
      if (err.code === "INTERNAL_SERVER_ERROR") {
        void recordErrorEvent({
          level: "error",
          message: err.message,
          stack: err.stack ?? null,
          route: path ? `/api/trpc/${path}` : "/api/trpc",
          requestId: ctx?.requestId ?? null,
          userId: ctx?.user?.id ?? null,
          metadata: { code: err.code, category: categoryForTrpcCode(err.code) },
        });
      }
      const sanitized = sanitizeTrpcMessage(err.code, err.message);
      if (sanitized !== err.message) {
        const safe = new TRPCError({ code: err.code, message: sanitized, cause: err });
        tagErrorWithRequestId(safe, ctx?.requestId);
        return { ok: false as const, error: safe, marker: undefined as never };
      }
      return { ok: false as const, error: err, marker: undefined as never };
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
    console.error("[trpc]", path, "INTERNAL_SERVER_ERROR", redactForLog(message), ctx?.requestId ?? "");
    const safe = new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Something went wrong while processing your request. Please try again.",
      cause: err,
    });
    tagErrorWithRequestId(safe, ctx?.requestId);
    return { ok: false as const, error: safe, marker: undefined as never };
  };

  try {
    const result = await next();
    return result.ok ? result : safeFailure(result.error);
  } catch (err) {
    return safeFailure(err);
  }
});

/**
 * Replay-safe mutations. A mutation that carries an idempotency key is
 * claimed before it runs; a repeat with the same key and input returns the
 * first result, and a failed attempt frees the key for a retry.
 */
const idempotentMutation = t.middleware(async ({ ctx, next, type, path, getRawInput }) => {
  if (type !== "mutation") return next();
  const key = idempotencyKeyFromHeader(ctx.req?.headers?.[IDEMPOTENCY_HEADER]);
  if (!key) return next();
  const input = await getRawInput();
  const scope = `${ctx.user?.id ?? 0}:${path ?? "unknown"}`;
  const data = await withIdempotency<unknown>({
    key,
    scope,
    input,
    run: async () => {
      const result = await next();
      if (!result.ok) throw result.error;
      return result.data;
    },
  });
  // A replay has no downstream context to merge, and no input middleware in
  // this chain needs the marker, so the marker stays empty.
  return { ok: true, data, marker: undefined } as unknown as Awaited<ReturnType<typeof next>>;
});

// The safe error boundary is the outermost layer, so it also covers failures
// of the database/RLS middleware itself, not only the resolver. A failure to
// open the request transaction must get the same reference and message as a
// failure inside a procedure.
const baseProcedure = t.procedure.use(safeErrorBoundary).use(withUserDatabase).use(idempotentMutation);

export const router = t.router;
export const publicProcedure = baseProcedure;
/** Test hook: the production procedure chain, including every middleware. */
export const baseProcedureForTests = baseProcedure;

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
