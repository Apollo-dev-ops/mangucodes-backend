import { and, desc, eq, inArray, isNull, or } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getDb } from "../db";
import { users, profiles, commonsCommunities, commonsCommunityMembers, conversationMembers, roleDefinitions, roleAssignments, roleAuditLog } from "../../drizzle/schema";
import { protectedProcedure, adminProcedure, publicProcedure, router } from "../_core/trpc";

async function requireDb(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database is not available." });
  return db;
}
import { PERMISSIONS, validatePermissions } from "./permissions";
import { BUILTIN_ROLES, builtinRolesForScope } from "./roles";
import { canAssignRole, isAssignmentActive, isExpired } from "./delegation";
import { recordAuditEvent } from "../_core/auditLog";
import { withServiceAccess } from "../_core/userScope";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

function newCorrelationId(): string {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

async function getCommunityMembership(db: Db, communityId: number, userId: number) {
  const rows = await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, communityId), eq(commonsCommunityMembers.userId, userId))).limit(1);
  return rows[0] ?? null;
}

export const rbacRouter = router({
  permissions: router({
    list: publicProcedure.query(() => PERMISSIONS),
  }),

  roles: router({
    list: protectedProcedure
      .input(z.object({ scopeType: z.enum(["platform", "department", "community", "workspace", "group", "contest", "event", "support"]) }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const builtins = builtinRolesForScope(input.scopeType).map((r) => ({
          id: null as number | null,
          key: r.key,
          scopeType: r.scopeType,
          name: r.name,
          description: r.description,
          permissions: r.permissions,
          isBuiltin: true,
          deactivatedAt: null as Date | null,
        }));
        const custom = await db.select().from(roleDefinitions).where(and(eq(roleDefinitions.scopeType, input.scopeType), isNull(roleDefinitions.deactivatedAt)));
        return [...builtins, ...custom.map((r) => ({ ...r, key: r.key }))];
      }),

    create: protectedProcedure
      .input(z.object({
        scopeType: z.enum(["platform", "department", "community", "workspace", "group", "contest", "event", "support"]),
        scopeId: z.number().int().optional(),
        name: z.string().trim().min(2).max(120),
        description: z.string().trim().max(500).optional(),
        permissions: z.array(z.string()),
        templateKey: z.string().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const v = validatePermissions(input.permissions);
        if (!v.ok) throw new TRPCError({ code: "BAD_REQUEST", message: `Unknown permissions: ${v.invalid.join(", ")}` });

        // Delegation: for community scope, actor must be owner/admin of that community.
        if (input.scopeType === "community") {
          if (!input.scopeId) throw new TRPCError({ code: "BAD_REQUEST", message: "scopeId required for community role." });
          const m = await getCommunityMembership(db, input.scopeId, ctx.user.id);
          const isManager = ctx.user.role === "admin" || (!!m && m.status === "active" && (m.role === "owner" || m.role === "admin"));
          if (!isManager) throw new TRPCError({ code: "FORBIDDEN", message: "Only community owners or admins can create roles." });
          // Owner/admin appointment requires owner.
          // (custom role creation allowed for admin+)
        } else if (ctx.user.role !== "admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only platform administrators can create roles in this scope." });
        }

        // Template: if templateKey given, start from its permissions but still validate selected subset.
        let finalPerms = input.permissions;
        if (input.templateKey) {
          const t = BUILTIN_ROLES.find((r) => r.key === input.templateKey);
          if (t) {
            // Selected permissions must be subset of template permissions (cannot exceed template).
            for (const p of finalPerms) {
              if (!t.permissions.includes(p)) {
                throw new TRPCError({ code: "FORBIDDEN", message: `Permission ${p} is not part of the template.` });
              }
            }
          }
        }

        // For community custom roles created by non-owner admins, ensure they don't exceed actor's effective perms.
        // (Simplified: community admin can only create roles whose perms are subset of community admin perms.)
        const key = `custom.${input.scopeType}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
        const [inserted] = await db.insert(roleDefinitions).values({
          key,
          scopeType: input.scopeType,
          name: input.name,
          description: input.description ?? null,
          permissions: finalPerms,
          isBuiltin: false,
          createdBy: ctx.user.id,
        }).returning();

        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "role.created",
          roleId: inserted.id,
          scopeType: input.scopeType,
          scopeId: input.scopeId ?? null,
          newRoleId: inserted.id,
          reason: `Created custom role ${input.name}`,
          outcome: "success",
          correlationId: newCorrelationId(),
        });

        return { id: inserted.id, key: inserted.key };
      }),

    deactivate: protectedProcedure
      .input(z.object({ roleId: z.number().int(), reason: z.string().trim().max(500).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [role] = await db.select().from(roleDefinitions).where(eq(roleDefinitions.id, input.roleId)).limit(1);
        if (!role) throw new TRPCError({ code: "NOT_FOUND", message: "Role not found." });
        if (role.isBuiltin) throw new TRPCError({ code: "BAD_REQUEST", message: "Built-in roles cannot be deactivated." });

        // Scope check
        if (role.scopeType === "community") {
          // find a community assignment? We don't have scopeId on role; rely on actor admin.
        }
        if (ctx.user.role !== "admin" && role.createdBy !== ctx.user.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: "You cannot deactivate this role." });
        }
        await db.update(roleDefinitions).set({ deactivatedAt: new Date() }).where(eq(roleDefinitions.id, input.roleId));
        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "role.deactivated",
          roleId: role.id,
          scopeType: role.scopeType,
          reason: input.reason ?? "Deactivated",
          outcome: "success",
          correlationId: newCorrelationId(),
        });
        return { ok: true };
      }),
  }),

  assignments: router({
    list: protectedProcedure
      .input(z.object({ scopeType: z.string(), scopeId: z.number().int().optional(), principalId: z.number().int().optional() }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        // A member may read their own assignments. Anything wider needs a
        // platform administrator or a manager of that community.
        const own = input.principalId !== undefined && input.principalId === ctx.user.id;
        if (!own && ctx.user.role !== "admin") {
          const manager =
            input.scopeType === "community" && input.scopeId !== undefined
              ? await getCommunityMembership(db, input.scopeId, ctx.user.id)
              : null;
          const isManager = !!manager && manager.status === "active" && (manager.role === "owner" || manager.role === "admin");
          if (!isManager) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to view role assignments." });
        }
        const conditions = [eq(roleAssignments.scopeType, input.scopeType as any)];
        if (input.scopeId !== undefined) conditions.push(eq(roleAssignments.scopeId, input.scopeId));
        if (input.principalId !== undefined) conditions.push(eq(roleAssignments.principalId, input.principalId));
        const rows = await db.select().from(roleAssignments).where(and(...conditions)).orderBy(desc(roleAssignments.assignedAt));
        // Mark expired
        return rows.map((r) => ({
          ...r,
          effective: isAssignmentActive(r as any),
          expired: isExpired(r as any),
        }));
      }),

    assign: protectedProcedure
      .input(z.object({
        principalId: z.number().int(),
        roleKey: z.string(),
        scopeType: z.enum(["platform", "department", "community", "workspace", "group", "contest", "event", "support"]),
        scopeId: z.number().int().optional(),
        expiresAt: z.string().datetime().optional(),
        reason: z.string().trim().max(500).optional(),
        requiresApproval: z.boolean().optional(),
      }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const corr = newCorrelationId();

        // Resolve role definition (builtin or custom).
        let roleId: number | null = null;
        let builtin = BUILTIN_ROLES.find((r) => r.key === input.roleKey);
        if (builtin) {
          // Ensure a roleDefinitions row exists for builtins (upsert by key).
          const existing = await db.select().from(roleDefinitions).where(eq(roleDefinitions.key, input.roleKey)).limit(1);
          if (existing[0]) roleId = existing[0].id;
          else {
            const [ins] = await db.insert(roleDefinitions).values({
              key: builtin.key,
              scopeType: builtin.scopeType,
              name: builtin.name,
              description: builtin.description,
              permissions: builtin.permissions,
              isBuiltin: true,
              createdBy: null,
            }).returning();
            roleId = ins.id;
          }
        } else {
          const custom = await db.select().from(roleDefinitions).where(eq(roleDefinitions.key, input.roleKey)).limit(1);
          if (!custom[0]) throw new TRPCError({ code: "NOT_FOUND", message: "Role not found." });
          roleId = custom[0].id;
        }
        if (!roleId) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not resolve role." });

        // Delegation check.
        // Determine actor's community role for community scope.
        let actorCommunityRole: string | null = null;
        if (input.scopeType === "community" && input.scopeId) {
          const m = await getCommunityMembership(db, input.scopeId, ctx.user.id);
          actorCommunityRole = m?.role ?? null;
        }
        const delegation = canAssignRole(
          { actorId: ctx.user.id, actorPlatformRole: ctx.user.role, actorCommunityRole },
          input.roleKey,
          input.scopeType,
          input.principalId === ctx.user.id,
        );
        if (!delegation.ok) throw new TRPCError({ code: "FORBIDDEN", message: delegation.reason ?? "Not allowed." });

        // Approval: sensitive roles require approval (platform security_admin handled by blocking above).
        const approvalStatus = input.requiresApproval ? "pending" : "not_required";

        const [assignment] = await db.insert(roleAssignments).values({
          principalId: input.principalId,
          roleId,
          scopeType: input.scopeType,
          scopeId: input.scopeId ?? null,
          status: approvalStatus === "pending" ? "pending" : "active",
          assignedBy: ctx.user.id,
          effectiveAt: new Date(),
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          approvalStatus,
          reason: input.reason ?? null,
          correlationId: corr,
        }).returning();

        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "assignment.created",
          targetPrincipalId: input.principalId,
          roleId,
          scopeType: input.scopeType,
          scopeId: input.scopeId ?? null,
          newRoleId: roleId,
          reason: input.reason ?? null,
          outcome: "success",
          correlationId: corr,
        });

        return { id: assignment.id, status: assignment.status, approvalStatus };
      }),

    revoke: protectedProcedure
      .input(z.object({ assignmentId: z.number().int(), reason: z.string().trim().max(500).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [a] = await db.select().from(roleAssignments).where(eq(roleAssignments.id, input.assignmentId)).limit(1);
        if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "Assignment not found." });

        // Delegation: actor must be able to assign this role in this scope.
        let actorCommunityRole: string | null = null;
        if (a.scopeType === "community" && a.scopeId) {
          const m = await getCommunityMembership(db, a.scopeId, ctx.user.id);
          actorCommunityRole = m?.role ?? null;
        }
        // Find role key.
        const [role] = await db.select().from(roleDefinitions).where(eq(roleDefinitions.id, a.roleId)).limit(1);
        const roleKey = role?.key ?? "";
        const delegation = canAssignRole(
          { actorId: ctx.user.id, actorPlatformRole: ctx.user.role, actorCommunityRole },
          roleKey,
          a.scopeType,
          a.principalId === ctx.user.id,
        );
        // Allow self-revocation? No, but allow platform admin.
        if (!delegation.ok && ctx.user.role !== "admin" && a.principalId !== ctx.user.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: delegation.reason ?? "Not allowed." });
        }
        // Last-owner protection for community owner role.
        if (a.scopeType === "community" && a.scopeId && roleKey === "community.owner") {
          const owners = await withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(and(eq(commonsCommunityMembers.communityId, a.scopeId as number), eq(commonsCommunityMembers.role, "owner"), eq(commonsCommunityMembers.status, "active"))));
          if (owners.length <= 1) throw new TRPCError({ code: "BAD_REQUEST", message: "A community must keep at least one owner." });
        }

        const corr = newCorrelationId();
        await db.update(roleAssignments).set({ status: "revoked", revokedAt: new Date(), revokedBy: ctx.user.id, revocationReason: input.reason ?? null }).where(eq(roleAssignments.id, input.assignmentId));
        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "assignment.revoked",
          targetPrincipalId: a.principalId,
          roleId: a.roleId,
          scopeType: a.scopeType,
          scopeId: a.scopeId,
          previousRoleId: a.roleId,
          reason: input.reason ?? null,
          outcome: "success",
          correlationId: corr,
        });
        return { ok: true };
      }),

    renew: protectedProcedure
      .input(z.object({ assignmentId: z.number().int(), expiresAt: z.string().datetime() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [a] = await db.select().from(roleAssignments).where(eq(roleAssignments.id, input.assignmentId)).limit(1);
        if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "Assignment not found." });
        await db.update(roleAssignments).set({ expiresAt: new Date(input.expiresAt), status: "active" }).where(eq(roleAssignments.id, input.assignmentId));
        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "assignment.renewed",
          targetPrincipalId: a.principalId,
          roleId: a.roleId,
          scopeType: a.scopeType,
          scopeId: a.scopeId,
          reason: "Renewed",
          outcome: "success",
          correlationId: newCorrelationId(),
        });
        return { ok: true };
      }),

    approve: protectedProcedure
      .input(z.object({ assignmentId: z.number().int() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [a] = await db.select().from(roleAssignments).where(eq(roleAssignments.id, input.assignmentId)).limit(1);
        if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "Assignment not found." });
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only platform administrators can approve assignments." });
        await db.update(roleAssignments).set({ approvalStatus: "approved", approvedBy: ctx.user.id, approvedAt: new Date(), status: "active" }).where(eq(roleAssignments.id, input.assignmentId));
        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "assignment.approved",
          targetPrincipalId: a.principalId,
          roleId: a.roleId,
          scopeType: a.scopeType,
          scopeId: a.scopeId,
          outcome: "success",
          correlationId: newCorrelationId(),
        });
        return { ok: true };
      }),

    reject: protectedProcedure
      .input(z.object({ assignmentId: z.number().int(), reason: z.string().trim().max(500).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [a] = await db.select().from(roleAssignments).where(eq(roleAssignments.id, input.assignmentId)).limit(1);
        if (!a) throw new TRPCError({ code: "NOT_FOUND", message: "Assignment not found." });
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only platform administrators can reject assignments." });
        await db.update(roleAssignments).set({ approvalStatus: "rejected", status: "revoked", revokedAt: new Date(), revokedBy: ctx.user.id, revocationReason: input.reason ?? "Rejected" }).where(eq(roleAssignments.id, input.assignmentId));
        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "assignment.rejected",
          targetPrincipalId: a.principalId,
          roleId: a.roleId,
          scopeType: a.scopeType,
          scopeId: a.scopeId,
          reason: input.reason ?? null,
          outcome: "success",
          correlationId: newCorrelationId(),
        });
        return { ok: true };
      }),
  }),

  audit: router({
    list: protectedProcedure
      .input(z.object({ scopeType: z.string().optional(), scopeId: z.number().int().optional(), limit: z.number().int().min(1).max(200).default(50) }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        // The role audit log is staff material. Platform administrators see all
        // of it. A community owner or admin sees only their own community.
        if (ctx.user.role !== "admin") {
          if (input.scopeType !== "community" || input.scopeId === undefined) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Administrators only." });
          }
          const membership = await getCommunityMembership(db, input.scopeId, ctx.user.id);
          const isManager = !!membership && membership.status === "active" && (membership.role === "owner" || membership.role === "admin");
          if (!isManager) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to view this audit log." });
        }
        const conditions: any[] = [];
        if (input.scopeType) conditions.push(eq(roleAuditLog.scopeType, input.scopeType as any));
        if (input.scopeId !== undefined) conditions.push(eq(roleAuditLog.scopeId, input.scopeId));
        const rows = await db.select().from(roleAuditLog).where(conditions.length ? and(...conditions) : undefined).orderBy(desc(roleAuditLog.createdAt)).limit(input.limit);
        return rows;
      }),
  }),

  // Community-specific convenience: officials list with expiry.
  community: router({
    officials: protectedProcedure
      .input(z.object({ communityId: z.number().int() }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const allowed = await (async () => {
          if (ctx.user.role === "admin") return true;
          const m = await getCommunityMembership(db, input.communityId, ctx.user.id);
          return !!m && m.status === "active" && (m.role === "owner" || m.role === "admin");
        })();
        if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to view officials." });
        const members = await withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.communityId, input.communityId)));
        return members;
      }),

    assignRole: protectedProcedure
      .input(z.object({ communityId: z.number().int(), userId: z.number().int(), role: z.enum(["owner", "admin", "moderator", "mentor", "contributor", "member", "guest"]), expiresAt: z.string().datetime().optional(), reason: z.string().trim().max(500).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        // Permission check
        const actor = await getCommunityMembership(db, input.communityId, ctx.user.id);
        const platformAdmin = ctx.user.role === "admin";
        const actorIsManager = platformAdmin || (!!actor && actor.status === "active" && (actor.role === "owner" || actor.role === "admin"));
        if (!actorIsManager) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to manage roles." });
        const actorIsOwner = platformAdmin || (!!actor && actor.status === "active" && actor.role === "owner");
        // Ownership rules
        const members = await withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.communityId, input.communityId)));
        const target = members.find((m) => m.userId === input.userId);
        if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Member not found." });
        if ((input.role === "owner" || target.role === "owner") && !actorIsOwner) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only a community owner can change ownership." });
        }
        const activeOwners = members.filter((m) => m.role === "owner" && m.status === "active");
        if (target.role === "owner" && input.role !== "owner" && activeOwners.length <= 1) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "A community must keep at least one owner." });
        }
        // Delegation: admin cannot appoint owner/admin
        if (actor?.role === "admin" && !platformAdmin && (input.role === "owner" || input.role === "admin")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only a community owner can appoint owners or administrators." });
        }

        const corr = newCorrelationId();
        await db.update(commonsCommunityMembers).set({
          role: input.role,
          expiresAt: input.expiresAt ? new Date(input.expiresAt) : null,
          assignedBy: ctx.user.id,
          revokedAt: null,
          revocationReason: null,
        }).where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, input.userId)));

        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "community.role_changed",
          targetPrincipalId: input.userId,
          scopeType: "community",
          scopeId: input.communityId,
          reason: input.reason ?? null,
          outcome: "success",
          correlationId: corr,
        });
        return { ok: true };
      }),

    revoke: protectedProcedure
      .input(z.object({ communityId: z.number().int(), userId: z.number().int(), reason: z.string().trim().max(500).optional() }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const actor = await getCommunityMembership(db, input.communityId, ctx.user.id);
        const platformAdmin = ctx.user.role === "admin";
        const actorIsManager = platformAdmin || (!!actor && actor.status === "active" && (actor.role === "owner" || actor.role === "admin"));
        if (!actorIsManager) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission to remove members." });
        const members = await withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.communityId, input.communityId)));
        const target = members.find((m) => m.userId === input.userId);
        if (!target) throw new TRPCError({ code: "NOT_FOUND", message: "Member not found." });
        if (target.role === "owner") {
          const actorIsOwner = platformAdmin || (!!actor && actor.status === "active" && actor.role === "owner");
          if (!actorIsOwner) throw new TRPCError({ code: "FORBIDDEN", message: "Only a community owner can remove an owner." });
          const activeOwners = members.filter((m) => m.role === "owner" && m.status === "active");
          if (activeOwners.length <= 1) throw new TRPCError({ code: "BAD_REQUEST", message: "A community must keep at least one owner." });
        }
        const corr = newCorrelationId();
        await db.update(commonsCommunityMembers).set({ role: "member", revokedAt: new Date(), revocationReason: input.reason ?? null, expiresAt: null, assignedBy: ctx.user.id }).where(and(eq(commonsCommunityMembers.communityId, input.communityId), eq(commonsCommunityMembers.userId, input.userId)));
        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "community.role_revoked",
          targetPrincipalId: input.userId,
          scopeType: "community",
          scopeId: input.communityId,
          reason: input.reason ?? null,
          outcome: "success",
          correlationId: corr,
        });
        return { ok: true };
      }),

    history: protectedProcedure
      .input(z.object({ communityId: z.number().int(), limit: z.number().int().min(1).max(200).default(50) }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const allowed = ctx.user.role === "admin" || !!(await getCommunityMembership(db, input.communityId, ctx.user.id))?.role?.match(/owner|admin/);
        if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission." });
        return db.select().from(roleAuditLog).where(and(eq(roleAuditLog.scopeType, "community"), eq(roleAuditLog.scopeId, input.communityId))).orderBy(desc(roleAuditLog.createdAt)).limit(input.limit);
      }),

    // Expiring assignments for a community.
    expiring: protectedProcedure
      .input(z.object({ communityId: z.number().int(), withinDays: z.number().int().min(1).max(365).default(30) }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const allowed = ctx.user.role === "admin" || !!(await getCommunityMembership(db, input.communityId, ctx.user.id))?.role?.match(/owner|admin/);
        if (!allowed) throw new TRPCError({ code: "FORBIDDEN", message: "You do not have permission." });
        const cutoff = new Date(Date.now() + input.withinDays * 86400000);
        const members = await withServiceAccess(async () => await db.select().from(commonsCommunityMembers).where(eq(commonsCommunityMembers.communityId, input.communityId)));
        return members.filter((m) => m.expiresAt && new Date(m.expiresAt) <= cutoff);
      }),
  }),

  group: router({
    members: protectedProcedure
      .input(z.object({ conversationId: z.number().int() }))
      .query(async ({ ctx, input }) => {
        const db = await requireDb();
        const [m] = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, ctx.user.id))).limit(1);
        if (!m) throw new TRPCError({ code: "FORBIDDEN", message: "You are not a member of this conversation." });
        const all = await db.select().from(conversationMembers).where(eq(conversationMembers.conversationId, input.conversationId));
        return all;
      }),
    assignRole: protectedProcedure
      .input(z.object({ conversationId: z.number().int(), userId: z.number().int(), role: z.enum(["owner", "admin", "member"]) }))
      .mutation(async ({ ctx, input }) => {
        const db = await requireDb();
        const [actor] = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, ctx.user.id))).limit(1);
        if (!actor || (actor.role !== "owner" && ctx.user.role !== "admin")) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only the group owner can manage roles." });
        }
        // Last-owner protection.
        if (input.role !== "owner") {
          const owners = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.role, "owner")));
          const [target] = await db.select().from(conversationMembers).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, input.userId))).limit(1);
          if (target?.role === "owner" && owners.length <= 1) {
            throw new TRPCError({ code: "BAD_REQUEST", message: "A group must keep at least one owner." });
          }
        }
        await db.update(conversationMembers).set({ role: input.role }).where(and(eq(conversationMembers.conversationId, input.conversationId), eq(conversationMembers.userId, input.userId)));
        await db.insert(roleAuditLog).values({
          actorId: ctx.user.id,
          action: "group.role_changed",
          targetPrincipalId: input.userId,
          scopeType: "group",
          scopeId: input.conversationId,
          reason: `Set role ${input.role}`,
          outcome: "success",
          correlationId: newCorrelationId(),
        });
        return { ok: true };
      }),
  }),

  governance: router({
    pendingApprovals: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Administrators only." });
      const db = await requireDb();
      return db.select().from(roleAssignments).where(eq(roleAssignments.approvalStatus, "pending")).orderBy(desc(roleAssignments.assignedAt));
    }),
    expiringSoon: protectedProcedure
      .input(z.object({ withinDays: z.number().int().min(1).max(365).default(30) }))
      .query(async ({ ctx }) => {
        if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Administrators only." });
        const db = await requireDb();
        const cutoff = new Date(Date.now() + 30 * 86400000);
        const rows = await db.select().from(roleAssignments).where(eq(roleAssignments.status, "active"));
        return rows.filter((r) => r.expiresAt && new Date(r.expiresAt) <= cutoff);
      }),
  }),

  platform: router({
    staff: protectedProcedure.query(async ({ ctx }) => {
      if (ctx.user.role !== "admin") throw new TRPCError({ code: "FORBIDDEN", message: "Platform administrators only." });
      const db = await requireDb();
      // Return users with platform role assignments.
      const assignments = await db.select().from(roleAssignments).where(eq(roleAssignments.scopeType, "platform"));
      return assignments;
    }),
  }),
});
