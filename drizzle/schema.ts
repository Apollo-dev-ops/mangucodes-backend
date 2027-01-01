import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
      id: serial("id").primaryKey(),
      openId: varchar("openId", { length: 64 }).notNull().unique(),
      name: text("name"),
      email: varchar("email", { length: 320 }),
      loginMethod: varchar("loginMethod", { length: 64 }),
      role: text("role", { enum: ["user", "admin"] }).default("user").notNull(),
      isBot: boolean("isBot").default(false).notNull(),
      emailVerified: boolean("emailVerified").default(false).notNull(),
      deletedAt: timestamp("deletedAt"),
      totpSecret: text("totpSecret"),
      totpEnabled: boolean("totpEnabled").default(false).notNull(),
      compromisedAt: timestamp("compromisedAt"),
      accountLocked: boolean("accountLocked").default(false).notNull(),
      lockedReason: text("lockedReason"),
      lockedAt: timestamp("lockedAt"),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull(),
      lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull()
    });
export const authSessions = pgTable(
      "auth_sessions",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
        // Double-submit CSRF token hash (SHA-256 of the raw token also held in a
        // readable cookie). Null for sessions issued before this column existed.
        csrfTokenHash: varchar("csrfTokenHash", { length: 64 }),
        expiresAt: timestamp("expiresAt").notNull(),
        revokedAt: timestamp("revokedAt"),
        // Idle tracking: updated on every authenticated use; an idle session is
        // revoked when now - lastUsedAt exceeds SESSION_IDLE_MS.
        lastUsedAt: timestamp("lastUsedAt").defaultNow().notNull(),
        deviceLabel: varchar("deviceLabel", { length: 120 }),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("auth_sessions_user_idx").on(table.userId), index("auth_sessions_expiry_idx").on(table.expiresAt)]
    );
export const profiles = pgTable(
      "profiles",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        displayName: varchar("displayName", { length: 80 }).notNull(),
        username: varchar("username", { length: 40 }).notNull(),
        bio: text("bio"),
        skillLevel: text("skillLevel", { enum: [
          "beginner",
          "developing",
          "intermediate",
          "advanced",
          "expert"
        ] }).default("beginner").notNull(),
        interests: varchar("interests", { length: 240 }),
        avatar: varchar("avatar", { length: 24 }).default("bot").notNull(),
        dailyGoal: integer("dailyGoal").default(1).notNull(),
        staffRole: text("staffRole", { enum: ["none", "mentor", "moderator"] }).default("none").notNull(),
        /** A private profile only shows its work to accepted followers. */
        isPrivate: boolean("isPrivate").default(false).notNull(),
        /** Activity privacy: choose which kinds of activity appear in the follow feed. */
        feedPosts: boolean("feedPosts").default(true).notNull(),
        feedProjects: boolean("feedProjects").default(true).notNull(),
        feedLessons: boolean("feedLessons").default(true).notNull(),
        onboarded: boolean("onboarded").default(true).notNull(),
        admissionNumber: varchar("admissionNumber", { length: 10 }),
        form: text("form", { enum: ["Form 4", "Grade 11", "Grade 12"] }),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("profiles_user_unique").on(table.userId),
        uniqueIndex("profiles_admission_number_unique").on(table.admissionNumber),
        uniqueIndex("profiles_username_unique").on(table.username)
      ]
    );
export const githubConnections = pgTable(
      "github_connections",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        githubUserId: varchar("githubUserId", { length: 32 }).notNull(),
        login: varchar("login", { length: 39 }).notNull(),
        avatarUrl: varchar("avatarUrl", { length: 500 }),
        encryptedAccessToken: text("encryptedAccessToken").notNull(),
        encryptedRefreshToken: text("encryptedRefreshToken"),
        accessTokenExpiresAt: timestamp("accessTokenExpiresAt"),
        refreshTokenExpiresAt: timestamp("refreshTokenExpiresAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("github_connections_user_unique").on(table.userId),
        uniqueIndex("github_connections_identity_unique").on(table.githubUserId)
      ]
    );
export const githubOAuthStates = pgTable(
      "github_oauth_states",
      {
        id: serial("id").primaryKey(),
        stateHash: varchar("stateHash", { length: 64 }).notNull(),
        userId: integer("userId").notNull(),
        purpose: text("purpose", { enum: ["connect", "personal_install", "organization_install"] }).notNull(),
        encryptedCodeVerifier: text("encryptedCodeVerifier"),
        returnUrl: varchar("returnUrl", { length: 500 }).notNull(),
        expiresAt: timestamp("expiresAt").notNull(),
        consumedAt: timestamp("consumedAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("github_oauth_state_hash_unique").on(table.stateHash),
        index("github_oauth_state_user_idx").on(table.userId),
        index("github_oauth_state_expiry_idx").on(table.expiresAt)
      ]
    );
export const learningPaths = pgTable("learning_paths", {
      id: serial("id").primaryKey(),
      title: varchar("title", { length: 160 }).notNull(),
      slug: varchar("slug", { length: 80 }).notNull(),
      subject: varchar("subject", { length: 60 }).notNull(),
      difficulty: text("difficulty", { enum: ["beginner", "intermediate", "advanced"] }).default("beginner").notNull(),
      description: text("description").notNull(),
      objectives: text("objectives"),
      estHours: integer("estHours").default(4).notNull(),
      accent: varchar("accent", { length: 16 }).default("lime").notNull(),
      sortOrder: integer("sortOrder").default(0).notNull(),
      status: text("status", { enum: ["draft", "published"] }).default("published").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [uniqueIndex("paths_slug_unique").on(table.slug)]);
export const lessons = pgTable("lessons", {
      id: serial("id").primaryKey(),
      pathId: integer("pathId").notNull(),
      title: varchar("title", { length: 160 }).notNull(),
      slug: varchar("slug", { length: 80 }).notNull(),
      sortOrder: integer("sortOrder").default(0).notNull(),
      content: text("content").notNull(),
      estMinutes: integer("estMinutes").default(15).notNull(),
      videoUrl: varchar("videoUrl", { length: 500 }),
      videoProvider: text("videoProvider", { enum: ["youtube", "vimeo", "file"] }),
      videoSeconds: integer("videoSeconds"),
      status: text("status", { enum: ["draft", "published"] }).default("published").notNull()
    }, (table) => [
      uniqueIndex("lessons_path_slug_unique").on(table.pathId, table.slug),
      index("lessons_path_idx").on(table.pathId),
      index("lessons_path_status_sort_idx").on(table.pathId, table.status, table.sortOrder)
    ]);
export const enrollments = pgTable("enrollments", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      pathId: integer("pathId").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("enrollments_user_path_unique").on(table.userId, table.pathId),
      index("enrollments_path_idx").on(table.pathId)
    ]);
export const lessonProgress = pgTable("lesson_progress", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      pathId: integer("pathId").notNull(),
      lessonId: integer("lessonId").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("progress_user_lesson_unique").on(table.userId, table.lessonId),
      index("progress_user_idx").on(table.userId),
      index("progress_user_path_idx").on(table.userId, table.pathId)
    ]);
export const problems = pgTable("problems", {
      id: serial("id").primaryKey(),
      title: varchar("title", { length: 160 }).notNull(),
      slug: varchar("slug", { length: 80 }).notNull(),
      topic: varchar("topic", { length: 60 }).notNull(),
      platform: text("platform", { enum: ["mangucodes", "codeforces", "leetcode"] }).default("mangucodes").notNull(),
      externalId: varchar("externalId", { length: 120 }),
      externalUrl: varchar("externalUrl", { length: 500 }),
      categories: text("categories"),
      sourceRating: integer("sourceRating"),
      difficulty: text("difficulty", { enum: ["easy", "medium", "hard", "unknown"] }).default("easy").notNull(),
      statement: text("statement").notNull(),
      inputSpec: text("inputSpec"),
      outputSpec: text("outputSpec"),
      constraints: text("constraints"),
      examples: text("examples"),
      hints: text("hints"),
      testCases: text("testCases"),
      contestId: integer("contestId"),
      status: text("status", { enum: ["draft", "published"] }).default("published").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("problems_slug_unique").on(table.slug),
      uniqueIndex("problems_platform_external_unique").on(table.platform, table.externalId),
      index("problems_platform_idx").on(table.platform),
      index("problems_status_platform_id_idx").on(table.status, table.platform, table.id),
      index("problems_status_difficulty_id_idx").on(table.status, table.difficulty, table.id),
      index("problems_status_topic_idx").on(table.status, table.topic)
    ]);
export const practiceSubmissions = pgTable("practice_submissions", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      problemId: integer("problemId").notNull(),
      problemTitle: varchar("problemTitle", { length: 160 }).notNull(),
      language: varchar("language", { length: 24 }).notNull(),
      code: text("code").notNull(),
      link: varchar("link", { length: 500 }),
      status: text("status", { enum: ["pending_review", "reviewed", "needs_revision"] }).default("pending_review").notNull(),
      feedback: text("feedback"),
      score: integer("score"),
      passed: integer("passed"),
      total: integer("total"),
      judgeResult: jsonb("judgeResult").$type(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      index("subs_user_idx").on(table.userId),
      index("subs_problem_idx").on(table.problemId),
      index("subs_user_status_idx").on(table.userId, table.status),
      index("subs_user_problem_idx").on(table.userId, table.problemId)
    ]);
export const contests = pgTable("contests", {
      id: serial("id").primaryKey(),
      title: varchar("title", { length: 160 }).notNull(),
      slug: varchar("slug", { length: 80 }).notNull(),
      description: text("description"),
      rules: text("rules"),
      startsAt: timestamp("startsAt").notNull(),
      endsAt: timestamp("endsAt").notNull(),
      status: text("status", { enum: ["scheduled", "running", "ended", "cancelled"] }).default("scheduled").notNull()
    }, (table) => [
      uniqueIndex("contests_slug_unique").on(table.slug),
      index("contests_status_starts_idx").on(table.status, table.startsAt)
    ]);
export const contestRegistrations = pgTable("contest_registrations", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      contestId: integer("contestId").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [uniqueIndex("contest_reg_user_unique").on(table.userId, table.contestId)]);
export const contestStandings = pgTable("contest_standings", {
      id: serial("id").primaryKey(),
      contestId: integer("contestId").notNull(),
      rank: integer("rank").notNull(),
      displayName: varchar("displayName", { length: 80 }).notNull(),
      solved: integer("solved").default(0).notNull(),
      points: integer("points").default(0).notNull()
    }, (table) => [index("standings_contest_idx").on(table.contestId)]);
export const projects = pgTable("projects", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      title: varchar("title", { length: 160 }).notNull(),
      slug: varchar("slug", { length: 80 }).notNull(),
      summary: text("summary").notNull(),
      description: text("description"),
      techStack: varchar("techStack", { length: 240 }),
      repoUrl: varchar("repoUrl", { length: 500 }),
      githubRepoId: varchar("githubRepoId", { length: 32 }),
      githubInstallationId: varchar("githubInstallationId", { length: 32 }),
      githubRepoSource: text("githubRepoSource", { enum: ["personal", "organization"] }),
      githubRepoOwner: varchar("githubRepoOwner", { length: 100 }),
      githubRepoName: varchar("githubRepoName", { length: 100 }),
      githubRepoVisibility: text("githubRepoVisibility", { enum: ["public", "private", "internal"] }),
      githubRepoDescription: text("githubRepoDescription"),
      githubRepoLanguage: varchar("githubRepoLanguage", { length: 100 }),
      githubRepoHtmlUrl: varchar("githubRepoHtmlUrl", { length: 500 }),
      demoUrl: varchar("demoUrl", { length: 500 }),
      status: text("status", { enum: ["idea", "recruiting", "in_progress", "paused", "completed"] }).default("idea").notNull(),
      openToCollab: boolean("openToCollab").default(true).notNull(),
      communityId: integer("communityId"),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("projects_slug_unique").on(table.slug),
      index("projects_github_repo_idx").on(table.githubRepoId)
    ]);
export const clubEvents = pgTable("club_events", {
      id: serial("id").primaryKey(),
      title: varchar("title", { length: 160 }).notNull(),
      slug: varchar("slug", { length: 80 }).notNull(),
      description: text("description"),
      kind: text("kind", { enum: ["workshop", "meeting", "hackathon", "competition", "showcase"] }).default("meeting").notNull(),
      startsAt: timestamp("startsAt").notNull(),
      endsAt: timestamp("endsAt"),
      location: varchar("location", { length: 160 }),
      capacity: integer("capacity"),
      communityId: integer("communityId"),
      status: text("status", { enum: ["scheduled", "done", "cancelled"] }).default("scheduled").notNull()
    }, (table) => [
      uniqueIndex("events_slug_unique").on(table.slug),
      index("events_status_starts_idx").on(table.status, table.startsAt)
    ]);
export const eventRegistrations = pgTable("event_registrations", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      eventId: integer("eventId").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [uniqueIndex("event_reg_user_unique").on(table.userId, table.eventId)]);
export const communities = pgTable("communities", {
      id: serial("id").primaryKey(),
      name: varchar("name", { length: 80 }).notNull(),
      slug: varchar("slug", { length: 80 }).notNull(),
      description: text("description"),
      icon: varchar("icon", { length: 8 }).default("\u2736").notNull(),
      category: varchar("category", { length: 60 }),
      rules: text("rules"),
      sortOrder: integer("sortOrder").default(0).notNull()
    }, (table) => [uniqueIndex("communities_slug_unique").on(table.slug)]);
export const communityMemberships = pgTable("community_memberships", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      communityId: integer("communityId").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [uniqueIndex("community_member_unique").on(table.userId, table.communityId)]);
export const posts = pgTable("posts", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      communityId: integer("communityId"),
      title: varchar("title", { length: 200 }).notNull(),
      body: text("body").notNull(),
      kind: text("kind", { enum: ["text", "question", "code", "project", "announcement"] }).default("text").notNull(),
      code: text("code"),
      language: varchar("language", { length: 24 }),
      tags: varchar("tags", { length: 240 }),
      pinned: boolean("pinned").default(false).notNull(),
      acceptedCommentId: integer("acceptedCommentId"),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      index("posts_created_idx").on(table.createdAt),
      index("posts_kind_created_idx").on(table.kind, table.createdAt),
      index("posts_user_idx").on(table.userId)
    ]);
export const comments = pgTable("comments", {
      id: serial("id").primaryKey(),
      postId: integer("postId").notNull(),
      userId: integer("userId").notNull(),
      parentId: integer("parentId"),
      body: text("body").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      index("comments_post_idx").on(table.postId),
      index("comments_user_idx").on(table.userId)
    ]);
export const postVotes = pgTable("post_votes", {
      id: serial("id").primaryKey(),
      postId: integer("postId").notNull(),
      userId: integer("userId").notNull(),
      value: integer("value").default(1).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [uniqueIndex("post_vote_unique").on(table.postId, table.userId)]);
export const notifications = pgTable("notifications", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      title: varchar("title", { length: 200 }).notNull(),
      body: text("body"),
      kind: text("kind", { enum: ["reply", "project", "event", "contest", "system", "mention", "dm", "follow", "course", "achievement", "kanban"] }).default("system").notNull(),
      link: varchar("link", { length: 200 }),
      read: boolean("read").default(false).notNull(),
      readAt: timestamp("readAt"),
      archived: boolean("archived").default(false).notNull(),
      dismissedAt: timestamp("dismissedAt"),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      index("notifications_user_idx").on(table.userId),
      index("notifications_user_created_idx").on(table.userId, table.createdAt),
      index("notifications_user_read_idx").on(table.userId, table.read)
    ]);
export const supportTickets = pgTable("support_tickets", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      subject: varchar("subject", { length: 200 }).notNull(),
      category: varchar("category", { length: 40 }).notNull(),
      priority: text("priority", { enum: ["low", "medium", "high"] }).default("medium").notNull(),
      description: text("description").notNull(),
      status: text("status", { enum: ["open", "in_progress", "resolved", "closed"] }).default("open").notNull(),
      resolutionNote: text("resolutionNote"),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    }, (table) => [index("tickets_user_idx").on(table.userId)]);
export const resources = pgTable("resources", {
      id: serial("id").primaryKey(),
      title: varchar("title", { length: 160 }).notNull(),
      url: varchar("url", { length: 500 }).notNull(),
      description: text("description"),
      category: varchar("category", { length: 60 }).notNull(),
      kind: varchar("kind", { length: 40 }).default("guide").notNull(),
      pinned: boolean("pinned").default(false).notNull(),
      tags: text("tags"),
      popularity: integer("popularity").default(0).notNull(),
      communityId: integer("communityId")
    }, (table) => [index("resources_community_idx").on(table.communityId)]);
export const legalDocuments = pgTable("legal_documents", {
      id: serial("id").primaryKey(),
      slug: varchar("slug", { length: 80 }).notNull(),
      version: varchar("version", { length: 24 }).notNull(),
      title: varchar("title", { length: 160 }).notNull(),
      body: text("body").notNull(),
      status: text("status", { enum: ["draft", "published", "retired"] }).default("draft").notNull(),
      effectiveAt: timestamp("effectiveAt"),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("legal_document_slug_version_unique").on(table.slug, table.version),
      index("legal_document_slug_status_idx").on(table.slug, table.status)
    ]);
export const legalAcceptances = pgTable("legal_acceptances", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      documentId: integer("documentId").notNull(),
      acceptedAt: timestamp("acceptedAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("legal_acceptance_user_document_unique").on(table.userId, table.documentId),
      index("legal_acceptance_user_idx").on(table.userId),
      index("legal_acceptance_document_idx").on(table.documentId)
    ]);
export const resourceAssets = pgTable("resource_assets", {
      id: serial("id").primaryKey(),
      resourceId: integer("resourceId").notNull(),
      storageKey: varchar("storageKey", { length: 500 }).notNull(),
      contentType: varchar("contentType", { length: 120 }).notNull().default("application/octet-stream"),
      byteSize: integer("byteSize"),
      sha256: varchar("sha256", { length: 64 }),
      rightsNote: text("rightsNote").notNull(),
      authorizedAt: timestamp("authorizedAt"),
      active: boolean("active").default(false).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("resource_asset_resource_unique").on(table.resourceId),
      index("resource_asset_active_idx").on(table.active)
    ]);
export const offlineEntitlements = pgTable("offline_entitlements", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      assetId: integer("assetId").notNull(),
      deviceIdHash: varchar("deviceIdHash", { length: 64 }).notNull(),
      claimedAt: timestamp("claimedAt").defaultNow().notNull(),
      expiresAt: timestamp("expiresAt").notNull(),
      revokedAt: timestamp("revokedAt"),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("offline_entitlement_user_asset_unique").on(table.userId, table.assetId),
      index("offline_entitlement_device_idx").on(table.deviceIdHash),
      index("offline_entitlement_expiry_idx").on(table.expiresAt)
    ]);
export const libraryShelf = pgTable("library_shelf", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      bookId: integer("bookId").notNull(),
      status: text("status", { enum: ["saved", "downloaded", "reading", "completed"] }).default("saved").notNull(),
      progress: integer("progress").default(0).notNull(),
      savedAt: timestamp("savedAt").defaultNow().notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    }, (table) => [
      uniqueIndex("library_shelf_user_book_unique").on(table.userId, table.bookId),
      index("library_shelf_user_idx").on(table.userId)
    ]);
export const reports = pgTable("reports", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      targetType: varchar("targetType", { length: 24 }).notNull(),
      targetId: integer("targetId").notNull(),
      reason: text("reason").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const releases = pgTable("releases", {
      id: serial("id").primaryKey(),
      version: varchar("version", { length: 24 }).notNull(),
      title: varchar("title", { length: 160 }).notNull(),
      notes: text("notes"),
      releasedAt: timestamp("releasedAt").defaultNow().notNull()
    });
export const seedMeta = pgTable("seed_meta", {
      key: varchar("key", { length: 80 }).primaryKey(),
      value: text("value"),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    });
export const commonsProfiles = pgTable("commons_profiles", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull().unique(),
      username: varchar("username", { length: 40 }).notNull(),
      bio: text("bio"),
      skills: text("skills"),
      presence: text("presence", { enum: ["online", "away", "busy", "dnd", "invisible"] }).default("online").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    });
export const reminders = pgTable(
      "reminders",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        kind: varchar("kind", { length: 40 }).notNull(),
        title: varchar("title", { length: 200 }).notNull(),
        body: text("body"),
        link: varchar("link", { length: 200 }),
        dueAt: timestamp("dueAt").notNull(),
        // Idempotency key prevents duplicate processing.
        idempotencyKey: varchar("idempotencyKey", { length: 64 }).notNull().unique(),
        status: text("status", { enum: ["pending", "processing", "done", "cancelled", "failed"] }).default("pending").notNull(),
        processedAt: timestamp("processedAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("reminders_due_idx").on(table.dueAt, table.status), index("reminders_user_idx").on(table.userId)]
    );
export const pushTokens = pgTable(
      "push_tokens",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        token: varchar("token", { length: 256 }).notNull(),
        platform: varchar("platform", { length: 16 }).default("unknown").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("push_tokens_token_unique").on(table.token)]
    );
export const rateLimitCounters = pgTable(
      "rate_limit_counters",
      {
        key: varchar("key", { length: 200 }).notNull(),
        windowStart: timestamp("windowStart").notNull(),
        count: integer("count").default(0).notNull()
      },
      (table) => [uniqueIndex("rate_limit_counters_window_unique").on(table.key, table.windowStart)]
    );
export const storageUsageCounters = pgTable(
      "storage_usage_counters",
      {
        bucket: varchar("bucket", { length: 128 }).notNull(),
        scope: varchar("scope", { length: 80 }).notNull(),
        bytesUsed: bigint("bytesUsed", { mode: "number" }).default(0).notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("storage_usage_counters_bucket_scope_unique").on(table.bucket, table.scope)]
    );
export const storageOperationCounters = pgTable(
      "storage_operation_counters",
      {
        bucket: varchar("bucket", { length: 128 }).notNull(),
        periodStart: timestamp("periodStart").notNull(),
        classA: bigint("classA", { mode: "number" }).default(0).notNull(),
        classB: bigint("classB", { mode: "number" }).default(0).notNull(),
        uploads: bigint("uploads", { mode: "number" }).default(0).notNull(),
        downloads: bigint("downloads", { mode: "number" }).default(0).notNull(),
        deletes: bigint("deletes", { mode: "number" }).default(0).notNull(),
        multipart: bigint("multipart", { mode: "number" }).default(0).notNull(),
        blocked: bigint("blocked", { mode: "number" }).default(0).notNull()
      },
      (table) => [uniqueIndex("storage_operation_counters_bucket_period_unique").on(table.bucket, table.periodStart)]
    );
export const commonsCommunities = pgTable("commons_communities", {
      id: serial("id").primaryKey(),
      slug: varchar("slug", { length: 80 }).notNull().unique(),
      name: varchar("name", { length: 120 }).notNull(),
      description: text("description"),
      visibility: text("visibility", { enum: ["public", "private", "invite"] }).default("public").notNull(),
      botsEnabled: boolean("botsEnabled").default(true).notNull(),
      guidelines: text("guidelines"),
      announcements: text("announcements").default("[]").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const commonsCommunityMembers = pgTable("commons_community_members", {
      id: serial("id").primaryKey(),
      communityId: integer("communityId").notNull(),
      userId: integer("userId").notNull(),
      role: text("role", { enum: ["owner", "admin", "moderator", "mentor", "contributor", "member", "guest"] }).default("member").notNull(),
      status: text("status", { enum: ["pending", "active", "rejected"] }).default("active").notNull(),
      requestedAt: timestamp("requestedAt"),
      approvedAt: timestamp("approvedAt"),
      approvedBy: integer("approvedBy"),
      joinedAt: timestamp("joinedAt").defaultNow().notNull(),
      /** Temporary assignment expiry; null means permanent. Enforced at auth time. */
      expiresAt: timestamp("expiresAt"),
      assignedBy: integer("assignedBy"),
      revokedAt: timestamp("revokedAt"),
      revocationReason: text("revocationReason")
    });
export const channels = pgTable(
      "commons_channels",
      {
        id: serial("id").primaryKey(),
        communityId: integer("communityId"),
        slug: varchar("slug", { length: 80 }).notNull(),
        name: varchar("name", { length: 120 }).notNull(),
        description: text("description"),
        type: text("type", { enum: ["general", "announcement", "learning", "technical", "project", "social", "support", "temporary"] }).default("general").notNull(),
        visibility: text("visibility", { enum: ["public", "private"] }).default("public").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("commons_channels_slug_unique").on(table.slug)]
    );
export const channelMembers = pgTable(
      "commons_channel_members",
      {
        id: serial("id").primaryKey(),
        channelId: integer("channelId").notNull(),
        userId: integer("userId").notNull(),
        joinedAt: timestamp("joinedAt").defaultNow().notNull()
      },
      // Matches migration 0005, so a duplicate join is a no-op at the database.
      (table) => [uniqueIndex("commons_channel_members_member_unique").on(table.channelId, table.userId)]
    );
export const conversations = pgTable(
      "commons_conversations",
      {
        id: serial("id").primaryKey(),
        kind: text("kind", { enum: ["channel", "direct", "group"] }).notNull(),
        channelId: integer("channelId"),
        title: varchar("title", { length: 160 }),
        // P3-13: canonical "lowId:highId" key for a direct conversation. Null for
        // channels and groups. The unique index is the database-level guarantee.
        dmKey: varchar("dmKey", { length: 32 }),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      // Matches migration 0007. NULL keys stay distinct, so groups are unaffected.
      (table) => [uniqueIndex("commons_conversations_dm_key_unique").on(table.dmKey)]
    );
export const conversationMembers = pgTable(
      "commons_conversation_members",
      {
        id: serial("id").primaryKey(),
        conversationId: integer("conversationId").notNull(),
        userId: integer("userId").notNull(),
        joinedAt: timestamp("joinedAt").defaultNow().notNull(),
        lastReadAt: timestamp("lastReadAt"),
        muted: boolean("muted").default(false).notNull(),
        archived: boolean("archived").default(false).notNull(),
        requestStatus: text("requestStatus", { enum: ["pending", "accepted", "declined"] }).default("accepted").notNull(),
        role: text("role", { enum: ["owner", "admin", "member"] }).default("member").notNull()
      },
      // Matches migration 0005, so a duplicate join is a no-op at the database.
      (table) => [uniqueIndex("commons_conversation_members_member_unique").on(table.conversationId, table.userId)]
    );
export const messages = pgTable("commons_messages", {
      id: serial("id").primaryKey(),
      conversationId: integer("conversationId").notNull(),
      authorId: integer("authorId").notNull(),
      parentMessageId: integer("parentMessageId"),
      content: text("content").notNull(),
      contentFormat: text("contentFormat", { enum: ["plain", "rich"] }).default("plain").notNull(),
      messageType: text("messageType", { enum: ["text", "system", "poll", "question", "event", "collaboration"] }).default("text").notNull(),
      edited: boolean("edited").default(false).notNull(),
      deletedAt: timestamp("deletedAt"),
      deliveryStatus: text("deliveryStatus", { enum: ["draft", "sending", "sent", "delivered", "failed", "retrying"] }).default("sent").notNull(),
      idempotencyKey: varchar("idempotencyKey", { length: 64 }),
      metadata: text("metadata"),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      updatedAt: timestamp("updatedAt")
    }, (table) => [
      // Matches migration 0051: one message per author and idempotency key.
      uniqueIndex("commons_messages_idempotency_unique")
        .on(table.authorId, table.idempotencyKey)
        .where(sql`${table.idempotencyKey} is not null`),
      index("messages_conversation_created_idx").on(table.conversationId, table.createdAt)
    ]);
export const messageReactions = pgTable("commons_message_reactions", {
      id: serial("id").primaryKey(),
      messageId: integer("messageId").notNull(),
      userId: integer("userId").notNull(),
      emoji: varchar("emoji", { length: 32 }).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const threads = pgTable("commons_threads", {
      id: serial("id").primaryKey(),
      messageId: integer("messageId").notNull().unique(),
      replyCount: integer("replyCount").default(0).notNull(),
      lastReplyAt: timestamp("lastReplyAt")
    });
export const threadFollowers = pgTable("commons_thread_followers", {
      id: serial("id").primaryKey(),
      threadId: integer("threadId").notNull(),
      userId: integer("userId").notNull()
    });
export const savedItems = pgTable("commons_saved_items", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      messageId: integer("messageId"),
      resourceId: integer("resourceId"),
      collectionId: integer("collectionId"),
      note: text("note"),
      archived: boolean("archived").default(false).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const savedCollections = pgTable("commons_saved_collections", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      name: varchar("name", { length: 120 }).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const discussions = pgTable("commons_discussions", {
      id: serial("id").primaryKey(),
      conversationId: integer("conversationId"),
      authorId: integer("authorId").notNull(),
      title: varchar("title", { length: 200 }).notNull(),
      body: text("body").notNull(),
      kind: text("kind", { enum: ["question", "discussion", "poll", "collaboration"] }).default("discussion").notNull(),
      acceptedAnswerId: integer("acceptedAnswerId"),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const polls = pgTable("commons_polls", {
      id: serial("id").primaryKey(),
      discussionId: integer("discussionId").notNull(),
      question: text("question").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const pollOptions = pgTable("commons_poll_options", {
      id: serial("id").primaryKey(),
      pollId: integer("pollId").notNull(),
      label: varchar("label", { length: 200 }).notNull()
    });
export const pollVotes = pgTable("commons_poll_votes", {
      id: serial("id").primaryKey(),
      pollId: integer("pollId").notNull(),
      optionId: integer("optionId").notNull(),
      userId: integer("userId").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const moderationReports = pgTable("commons_moderation_reports", {
      id: serial("id").primaryKey(),
      reporterId: integer("reporterId").notNull(),
      targetType: text("targetType", { enum: ["message", "user", "community", "channel"] }).notNull(),
      targetId: integer("targetId").notNull(),
      communityId: integer("communityId"),
      reason: text("reason").notNull(),
      status: text("status", { enum: ["open", "reviewing", "resolved", "dismissed"] }).default("open").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const moderationActions = pgTable("commons_moderation_actions", {
      id: serial("id").primaryKey(),
      reportId: integer("reportId"),
      actorId: integer("actorId").notNull(),
      action: text("action", { enum: ["warn", "remove", "restrict", "suspend", "ban"] }).notNull(),
      scope: text("scope", { enum: ["message", "community", "platform"] }).notNull(),
      reason: text("reason").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const moderationAppeals = pgTable("commons_moderation_appeals", {
      id: serial("id").primaryKey(),
      reportId: integer("reportId").notNull(),
      userId: integer("userId").notNull(),
      reason: text("reason").notNull(),
      status: text("status", { enum: ["open", "upheld", "overturned", "dismissed"] }).default("open").notNull(),
      resolutionNote: text("resolutionNote"),
      resolvedBy: integer("resolvedBy"),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      resolvedAt: timestamp("resolvedAt")
    }, (table) => [
      uniqueIndex("moderation_appeals_open_unique").on(table.reportId, table.userId).where(sql`"status" = 'open'`),
      index("moderation_appeals_report_idx").on(table.reportId),
      index("moderation_appeals_user_idx").on(table.userId, table.createdAt)
    ]);
export const userBlocks = pgTable("commons_user_blocks", {
      id: serial("id").primaryKey(),
      blockerId: integer("blockerId").notNull(),
      blockedId: integer("blockedId").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const typingIndicators = pgTable("commons_typing_indicators", {
      id: serial("id").primaryKey(),
      conversationId: integer("conversationId").notNull(),
      userId: integer("userId").notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    }, (table) => [uniqueIndex("commons_typing_conv_user_unique").on(table.conversationId, table.userId), index("commons_typing_conv_idx").on(table.conversationId)]);
export const userFollows = pgTable(
      "social_follows",
      {
        id: serial("id").primaryKey(),
        followerId: integer("followerId").notNull(),
        followingId: integer("followingId").notNull(),
        status: text("status", { enum: ["accepted", "pending"] }).default("accepted").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("social_follows_pair_unique").on(table.followerId, table.followingId),
        index("social_follows_following_idx").on(table.followingId, table.status),
        index("social_follows_follower_idx").on(table.followerId, table.status)
      ]
    );
export const notificationPrefs = pgTable("commons_notification_prefs", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull().unique(),
      mentions: boolean("mentions").default(true).notNull(),
      replies: boolean("replies").default(true).notNull(),
      dms: boolean("dms").default(true).notNull(),
      quietHoursStart: varchar("quietHoursStart", { length: 5 }),
      quietHoursEnd: varchar("quietHoursEnd", { length: 5 }),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    });
export const bots = pgTable("bots", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull().unique(),
      name: varchar("name", { length: 80 }).notNull(),
      enabled: boolean("enabled").default(true).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    });
export const botTokens = pgTable("bot_tokens", {
      id: serial("id").primaryKey(),
      botId: integer("botId").notNull(),
      tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      revokedAt: timestamp("revokedAt")
    });
export const botScopes = pgTable("bot_scopes", {
      id: serial("id").primaryKey(),
      botId: integer("botId").notNull(),
      communityId: integer("communityId").notNull(),
      scope: varchar("scope", { length: 40 }).notNull(),
      grantedBy: integer("grantedBy").notNull(),
      grantedAt: timestamp("grantedAt").defaultNow().notNull()
    });
export const botAuditLog = pgTable("bot_audit_log", {
      id: serial("id").primaryKey(),
      botId: integer("botId").notNull(),
      communityId: integer("communityId"),
      action: varchar("action", { length: 60 }).notNull(),
      targetType: varchar("targetType", { length: 24 }),
      targetId: integer("targetId"),
      reason: text("reason"),
      metadata: jsonb("metadata").$type(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const botEventQueue = pgTable("bot_event_queue", {
      id: serial("id").primaryKey(),
      eventType: varchar("eventType", { length: 40 }).notNull(),
      payload: jsonb("payload").$type().notNull(),
      status: text("status", { enum: ["pending", "processing", "done", "deferred", "failed"] }).default("pending").notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      processedAt: timestamp("processedAt")
    });
export const communityWebhooks = pgTable("community_webhooks", {
      id: serial("id").primaryKey(),
      communityId: integer("communityId").notNull(),
      url: varchar("url", { length: 500 }).notNull(),
      secretEncrypted: text("secretEncrypted").notNull(),
      enabled: boolean("enabled").default(true).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const aiFeedback = pgTable(
      "ai_feedback",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        messageId: integer("messageId"),
        submissionId: integer("submissionId"),
        rating: text("rating", { enum: ["helpful", "unhelpful"] }).notNull(),
        category: text("category", { enum: ["incorrect", "unclear", "code_wrong", "leak", "other"] }),
        correction: text("correction"),
        model: varchar("model", { length: 120 }),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("ai_feedback_user_idx").on(table.userId), index("ai_feedback_created_idx").on(table.createdAt)]
    );
export const knowledgeDocuments = pgTable(
      "knowledge_documents",
      {
        id: serial("id").primaryKey(),
        title: varchar("title", { length: 240 }).notNull(),
        content: text("content").notNull(),
        source: varchar("source", { length: 240 }),
        verified: boolean("verified").default(false).notNull(),
        embedding: jsonb("embedding").$type(),
        embeddingModel: varchar("embeddingModel", { length: 80 }),
        version: integer("version").default(1).notNull(),
        expiresAt: timestamp("expiresAt"),
        createdBy: integer("createdBy"),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [index("knowledge_documents_verified_idx").on(table.verified)]
    );
export const aiSecurityIncidents = pgTable(
      "ai_security_incidents",
      {
        id: serial("id").primaryKey(),
        kind: text("kind", { enum: ["injection", "secret_leak", "policy_violation", "tool_abuse", "other"] }).notNull(),
        severity: text("severity", { enum: ["low", "medium", "high", "critical"] }).default("medium").notNull(),
        actorId: integer("actorId"),
        botId: integer("botId"),
        detail: text("detail").notNull(),
        blocked: boolean("blocked").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("ai_security_incidents_created_idx").on(table.createdAt)]
    );
export const integrationEvents = pgTable(
      "integration_events",
      {
        id: serial("id").primaryKey(),
        direction: text("direction", { enum: ["freebuff_to_ai", "ai_to_freebuff"] }).notNull(),
        kind: varchar("kind", { length: 80 }).notNull(),
        idempotencyKey: varchar("idempotencyKey", { length: 64 }).notNull().unique(),
        payload: jsonb("payload").$type().notNull(),
        status: text("status", { enum: ["pending", "done", "failed"] }).default("pending").notNull(),
        result: jsonb("result").$type(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        processedAt: timestamp("processedAt")
      },
      (table) => [index("integration_events_status_idx").on(table.status)]
    );
export const toolAuditLog = pgTable(
      "tool_audit_log",
      {
        id: serial("id").primaryKey(),
        toolId: varchar("toolId", { length: 80 }).notNull(),
        actorId: integer("actorId"),
        botId: integer("botId"),
        inputHash: varchar("inputHash", { length: 64 }),
        result: text("result", { enum: ["ok", "denied", "error"] }).notNull(),
        detail: text("detail"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("tool_audit_log_created_idx").on(table.createdAt)]
    );
export const modelVersions = pgTable("model_versions", {
      id: serial("id").primaryKey(),
      name: varchar("name", { length: 120 }).notNull(),
      provider: varchar("provider", { length: 80 }).notNull(),
      config: jsonb("config").$type().notNull(),
      active: boolean("active").default(false).notNull(),
      createdAt: timestamp("createdAt").defaultNow().notNull()
    });
export const evalRuns = pgTable(
      "eval_runs",
      {
        id: serial("id").primaryKey(),
        modelVersionId: integer("modelVersionId"),
        suite: varchar("suite", { length: 80 }).notNull(),
        metrics: jsonb("metrics").$type().notNull(),
        passed: boolean("passed").default(false).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("eval_runs_created_idx").on(table.createdAt)]
    );
export const sandboxExecutions = pgTable(
      "sandbox_executions",
      {
        id: serial("id").primaryKey(),
        submissionId: integer("submissionId"),
        language: varchar("language", { length: 40 }).notNull(),
        status: text("status", { enum: ["ok", "timeout", "error", "blocked"] }).notNull(),
        durationMs: integer("durationMs"),
        memoryKb: integer("memoryKb"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("sandbox_executions_created_idx").on(table.createdAt)]
    );
export const mikoConversations = pgTable(
      "miko_conversations",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        title: varchar("title", { length: 120 }).default("New chat").notNull(),
        pinned: boolean("pinned").default(false).notNull(),
        archivedAt: timestamp("archivedAt"),
        lastMessageAt: timestamp("lastMessageAt").defaultNow().notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [index("miko_conversations_user_idx").on(table.userId, table.lastMessageAt)]
    );
export const mikoMessages = pgTable(
      "miko_messages",
      {
        id: serial("id").primaryKey(),
        conversationId: integer("conversationId").notNull(),
        role: text("role", { enum: ["user", "assistant"] }).notNull(),
        content: text("content").notNull(),
        model: varchar("model", { length: 120 }),
        activity: jsonb("activity").$type(),
        usage: jsonb("usage").$type(),
        error: text("error"),
        idempotencyKey: varchar("idempotencyKey", { length: 128 }),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("miko_messages_conversation_idx").on(table.conversationId, table.id), uniqueIndex("miko_messages_idempotency_unique").on(table.conversationId, table.idempotencyKey)]
    );
export const mikoMemories = pgTable(
      "miko_memories",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        content: varchar("content", { length: 500 }).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [index("miko_memories_user_idx").on(table.userId, table.createdAt)]
    );
export const mikoPreferences = pgTable("miko_preferences", {
      userId: integer("userId").primaryKey(),
      memoryEnabled: boolean("memoryEnabled").default(true).notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    });
export const liveRooms = pgTable(
      "live_rooms",
      {
        id: serial("id").primaryKey(),
        name: varchar("name", { length: 80 }).notNull(),
        roomId: varchar("roomId", { length: 32 }).notNull(),
        visibility: text("visibility", { enum: ["public", "private"] }).default("public").notNull(),
        passcodeHash: text("passcodeHash"),
        createdBy: integer("createdBy").notNull(),
        communityId: integer("communityId"),
        channelId: integer("channelId"),
        topic: varchar("topic", { length: 160 }),
        capacity: integer("capacity").default(25).notNull(),
        kind: text("kind", { enum: ["meeting", "voice", "study", "pair"] }).default("meeting").notNull(),
        status: text("status", { enum: ["open", "closed"] }).default("open").notNull(),
        // The room conversation reuses commons_conversations and commons_messages.
        conversationId: integer("conversationId"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("live_rooms_name_unique").on(table.name),
        uniqueIndex("live_rooms_room_id_unique").on(table.roomId),
        index("live_rooms_created_by_idx").on(table.createdBy),
        index("live_rooms_community_idx").on(table.communityId),
        index("live_rooms_kind_status_idx").on(table.kind, table.status)
      ]
    );

/** Room membership, presence and moderation role. */
export const liveRoomMembers = pgTable(
  "live_room_members",
  {
    id: serial("id").primaryKey(),
    liveRoomId: integer("liveRoomId").notNull(),
    userId: integer("userId").notNull(),
    role: text("role", { enum: ["host", "cohost", "moderator", "speaker", "participant", "audience"] })
      .default("participant")
      .notNull(),
    muted: boolean("muted").default(true).notNull(),
    cameraOn: boolean("cameraOn").default(false).notNull(),
    handRaised: boolean("handRaised").default(false).notNull(),
    joinedAt: timestamp("joinedAt").defaultNow().notNull(),
    lastSeenAt: timestamp("lastSeenAt").defaultNow().notNull(),
    leftAt: timestamp("leftAt"),
  },
  (table) => [
    uniqueIndex("live_room_members_member_unique").on(table.liveRoomId, table.userId),
    index("live_room_members_presence_idx").on(table.liveRoomId, table.lastSeenAt),
  ],
);

/** One shared notes/code document per room, protected by a version number. */
export const liveRoomNotes = pgTable(
  "live_room_notes",
  {
    id: serial("id").primaryKey(),
    liveRoomId: integer("liveRoomId").notNull(),
    content: text("content").default("").notNull(),
    version: integer("version").default(1).notNull(),
    updatedBy: integer("updatedBy").notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  (table) => [uniqueIndex("live_room_notes_room_unique").on(table.liveRoomId)],
);

/** Shared room files. Text files keep their content in the row. */
export const liveRoomFiles = pgTable(
  "live_room_files",
  {
    id: serial("id").primaryKey(),
    liveRoomId: integer("liveRoomId").notNull(),
    fileName: varchar("fileName", { length: 255 }).notNull(),
    contentType: varchar("contentType", { length: 120 }).default("text/plain").notNull(),
    content: text("content"),
    externalUrl: varchar("externalUrl", { length: 1000 }),
    uploadedBy: integer("uploadedBy").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [index("live_room_files_room_idx").on(table.liveRoomId)],
);

export type LiveRoomMember = typeof liveRoomMembers.$inferSelect;
export type LiveRoomNote = typeof liveRoomNotes.$inferSelect;
export type LiveRoomFile = typeof liveRoomFiles.$inferSelect;
export const roleDefinitions = pgTable(
      "role_definitions",
      {
        id: serial("id").primaryKey(),
        /** Stable machine key, e.g. "community.moderator" or "custom.<uuid>". */
        key: varchar("key", { length: 120 }).notNull().unique(),
        scopeType: text("scopeType", { enum: ["platform", "department", "community", "workspace", "group", "contest", "event", "support"] }).notNull(),
        name: varchar("name", { length: 120 }).notNull(),
        description: text("description"),
        /** JSON array of permission keys. Validated server-side against the registry. */
        permissions: jsonb("permissions").$type().notNull().default([]),
        isBuiltin: boolean("isBuiltin").default(false).notNull(),
        createdBy: integer("createdBy"),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        deactivatedAt: timestamp("deactivatedAt")
      },
      (table) => [index("role_definitions_scope_idx").on(table.scopeType)]
    );
export const roleAssignments = pgTable(
      "role_assignments",
      {
        id: serial("id").primaryKey(),
        principalId: integer("principalId").notNull(),
        roleId: integer("roleId").notNull(),
        scopeType: text("scopeType", { enum: ["platform", "department", "community", "workspace", "group", "contest", "event", "support"] }).notNull(),
        scopeId: integer("scopeId"),
        status: text("status", { enum: ["active", "pending", "revoked", "expired"] }).default("active").notNull(),
        assignedBy: integer("assignedBy").notNull(),
        assignedAt: timestamp("assignedAt").defaultNow().notNull(),
        effectiveAt: timestamp("effectiveAt").defaultNow().notNull(),
        expiresAt: timestamp("expiresAt"),
        revokedAt: timestamp("revokedAt"),
        revokedBy: integer("revokedBy"),
        revocationReason: text("revocationReason"),
        approvalStatus: text("approvalStatus", { enum: ["not_required", "pending", "approved", "rejected"] }).default("not_required").notNull(),
        approvedBy: integer("approvedBy"),
        approvedAt: timestamp("approvedAt"),
        reason: text("reason"),
        correlationId: varchar("correlationId", { length: 64 })
      },
      (table) => [
        index("role_assignments_principal_idx").on(table.principalId),
        index("role_assignments_scope_idx").on(table.scopeType, table.scopeId),
        index("role_assignments_status_idx").on(table.status),
        index("role_assignments_expires_idx").on(table.expiresAt)
      ]
    );
export const roleAuditLog = pgTable(
      "role_audit_log",
      {
        id: serial("id").primaryKey(),
        actorId: integer("actorId").notNull(),
        action: varchar("action", { length: 60 }).notNull(),
        targetPrincipalId: integer("targetPrincipalId"),
        roleId: integer("roleId"),
        scopeType: text("scopeType", { enum: ["platform", "department", "community", "workspace", "group", "contest", "event", "support"] }),
        scopeId: integer("scopeId"),
        previousRoleId: integer("previousRoleId"),
        newRoleId: integer("newRoleId"),
        reason: text("reason"),
        outcome: text("outcome", { enum: ["success", "denied", "failed"] }).default("success").notNull(),
        correlationId: varchar("correlationId", { length: 64 }),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("role_audit_log_created_idx").on(table.createdAt), index("role_audit_log_actor_idx").on(table.actorId)]
    );
export const courses = pgTable(
      "courses",
      {
        id: serial("id").primaryKey(),
        slug: varchar("slug", { length: 80 }).notNull(),
        title: varchar("title", { length: 160 }).notNull(),
        summary: text("summary").notNull(),
        description: text("description"),
        level: text("level", { enum: ["beginner", "intermediate", "advanced"] }).default("beginner").notNull(),
        instructorId: integer("instructorId").notNull(),
        accent: varchar("accent", { length: 16 }).default("cobalt").notNull(),
        status: text("status", { enum: ["draft", "review", "published"] }).default("draft").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("courses_slug_unique").on(table.slug), index("courses_instructor_idx").on(table.instructorId)]
    );
export const coursePaths = pgTable(
      "course_paths",
      {
        id: serial("id").primaryKey(),
        courseId: integer("courseId").notNull(),
        pathId: integer("pathId").notNull(),
        sortOrder: integer("sortOrder").default(0).notNull()
      },
      (table) => [
        uniqueIndex("course_paths_pair_unique").on(table.courseId, table.pathId),
        index("course_paths_course_idx").on(table.courseId)
      ]
    );
export const courseEnrollments = pgTable(
      "course_enrollments",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        courseId: integer("courseId").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("course_enrollments_pair_unique").on(table.userId, table.courseId)]
    );
export const flashcardDecks = pgTable(
      "flashcard_decks",
      {
        id: serial("id").primaryKey(),
        ownerId: integer("ownerId").notNull(),
        title: varchar("title", { length: 160 }).notNull(),
        description: text("description"),
        topic: varchar("topic", { length: 60 }),
        visibility: text("visibility", { enum: ["public", "private"] }).default("public").notNull(),
        status: text("status", { enum: ["draft", "published"] }).default("published").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [index("flashcard_decks_owner_idx").on(table.ownerId), index("flashcard_decks_visibility_idx").on(table.visibility)]
    );
export const flashcards = pgTable(
      "flashcards",
      {
        id: serial("id").primaryKey(),
        deckId: integer("deckId").notNull(),
        front: text("front").notNull(),
        back: text("back").notNull(),
        sortOrder: integer("sortOrder").default(0).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("flashcards_deck_idx").on(table.deckId)]
    );
export const flashcardReviews = pgTable(
      "flashcard_reviews",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        cardId: integer("cardId").notNull(),
        deckId: integer("deckId").notNull(),
        result: text("result", { enum: ["again", "good", "easy"] }).notNull(),
        reviewedAt: timestamp("reviewedAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("flashcard_reviews_user_card_unique").on(table.userId, table.cardId),
        index("flashcard_reviews_user_deck_idx").on(table.userId, table.deckId)
      ]
    );
export const kahootQuizzes = pgTable(
      "kahoot_quizzes",
      {
        id: serial("id").primaryKey(),
        ownerId: integer("ownerId").notNull(),
        title: varchar("title", { length: 160 }).notNull(),
        topic: varchar("topic", { length: 60 }).notNull(),
        description: text("description"),
        url: varchar("url", { length: 500 }).notNull(),
        level: text("level", { enum: ["beginner", "intermediate", "advanced"] }).default("beginner").notNull(),
        format: text("format", { enum: ["live", "self_paced"] }).default("live").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("kahoot_quizzes_topic_idx").on(table.topic)]
    );
export const kahootSessions = pgTable(
      "kahoot_sessions",
      {
        id: serial("id").primaryKey(),
        quizId: integer("quizId").notNull(),
        hostId: integer("hostId").notNull(),
        joinCode: varchar("joinCode", { length: 16 }),
        startsAt: timestamp("startsAt").notNull(),
        capacity: integer("capacity"),
        notes: text("notes"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("kahoot_sessions_starts_idx").on(table.startsAt)]
    );
export const kahootRegistrations = pgTable(
      "kahoot_registrations",
      {
        id: serial("id").primaryKey(),
        sessionId: integer("sessionId").notNull(),
        userId: integer("userId").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("kahoot_registrations_pair_unique").on(table.sessionId, table.userId)]
    );
export const attachments = pgTable(
      "attachments",
      {
        id: serial("id").primaryKey(),
        ownerId: integer("ownerId").notNull(),
        targetType: text("targetType", { enum: ["post", "comment", "message", "project", "lesson", "support", "miko"] }).notNull(),
        targetId: integer("targetId"),
        fileName: varchar("fileName", { length: 255 }).notNull(),
        contentType: varchar("contentType", { length: 120 }).notNull(),
        byteSize: integer("byteSize").notNull(),
        storageKey: varchar("storageKey", { length: 500 }).notNull(),
        sha256: varchar("sha256", { length: 64 }).notNull(),
        status: text("status", { enum: ["quarantined", "approved", "blocked"] }).default("quarantined").notNull(),
        reviewedBy: integer("reviewedBy"),
        reviewedAt: timestamp("reviewedAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [
        index("attachments_target_idx").on(table.targetType, table.targetId),
        index("attachments_owner_idx").on(table.ownerId),
        index("attachments_status_idx").on(table.status)
      ]
    );
export const discordConnections = pgTable(
      "discord_connections",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        discordUserId: varchar("discordUserId", { length: 32 }).notNull(),
        username: varchar("username", { length: 80 }).notNull(),
        guildId: varchar("guildId", { length: 32 }),
        guildName: varchar("guildName", { length: 120 }),
        encryptedAccessToken: text("encryptedAccessToken").notNull(),
        encryptedRefreshToken: text("encryptedRefreshToken"),
        expiresAt: timestamp("expiresAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("discord_connections_user_unique").on(table.userId),
        uniqueIndex("discord_connections_identity_unique").on(table.discordUserId)
      ]
    );
export const discordOAuthStates = pgTable(
      "discord_oauth_states",
      {
        id: serial("id").primaryKey(),
        stateHash: varchar("stateHash", { length: 64 }).notNull(),
        userId: integer("userId").notNull(),
        expiresAt: timestamp("expiresAt").notNull(),
        consumedAt: timestamp("consumedAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("discord_oauth_state_unique").on(table.stateHash)]
    );
export const discordBridges = pgTable(
      "discord_bridges",
      {
        id: serial("id").primaryKey(),
        channelId: integer("channelId").notNull(),
        discordChannelId: varchar("discordChannelId", { length: 32 }).notNull(),
        createdBy: integer("createdBy").notNull(),
        enabled: boolean("enabled").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("discord_bridges_channel_unique").on(table.channelId)]
    );
export const discordRelayQueue = pgTable(
      "discord_relay_queue",
      {
        id: serial("id").primaryKey(),
        bridgeId: integer("bridgeId").notNull(),
        messageId: integer("messageId").notNull(),
        status: text("status", { enum: ["pending", "sent", "failed"] }).default("pending").notNull(),
        attempts: integer("attempts").default(0).notNull(),
        detail: text("detail"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("discord_relay_message_unique").on(table.messageId),
        index("discord_relay_status_idx").on(table.status)
      ]
    );
export const slackConnections = pgTable(
      "slack_connections",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        teamId: varchar("teamId", { length: 32 }).notNull(),
        teamName: varchar("teamName", { length: 120 }).notNull(),
        botUserId: varchar("botUserId", { length: 32 }),
        slackUserId: varchar("slackUserId", { length: 32 }),
        scope: text("scope"),
        encryptedBotToken: text("encryptedBotToken").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("slack_connections_user_unique").on(table.userId),
        uniqueIndex("slack_connections_team_unique").on(table.teamId)
      ]
    );
export const slackOAuthStates = pgTable(
      "slack_oauth_states",
      {
        id: serial("id").primaryKey(),
        stateHash: varchar("stateHash", { length: 64 }).notNull(),
        userId: integer("userId").notNull(),
        returnUrl: text("returnUrl").notNull(),
        expiresAt: timestamp("expiresAt").notNull(),
        consumedAt: timestamp("consumedAt"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("slack_oauth_state_unique").on(table.stateHash)]
    );
export const slackBridges = pgTable(
      "slack_bridges",
      {
        id: serial("id").primaryKey(),
        channelId: integer("channelId").notNull(),
        slackChannelId: varchar("slackChannelId", { length: 32 }).notNull(),
        teamId: varchar("teamId", { length: 32 }),
        createdBy: integer("createdBy").notNull(),
        enabled: boolean("enabled").default(true).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("slack_bridges_channel_unique").on(table.channelId)]
    );
export const slackRelayQueue = pgTable(
      "slack_relay_queue",
      {
        id: serial("id").primaryKey(),
        bridgeId: integer("bridgeId").notNull(),
        messageId: integer("messageId").notNull(),
        status: text("status", { enum: ["pending", "sent", "failed"] }).default("pending").notNull(),
        attempts: integer("attempts").default(0).notNull(),
        detail: text("detail"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("slack_relay_message_unique").on(table.messageId),
        index("slack_relay_status_idx").on(table.status)
      ]
    );
export const slackEventDeliveries = pgTable(
      "slack_event_deliveries",
      {
        id: serial("id").primaryKey(),
        eventId: varchar("eventId", { length: 64 }).notNull(),
        type: varchar("type", { length: 60 }).notNull(),
        teamId: varchar("teamId", { length: 32 }),
        channelId: varchar("channelId", { length: 32 }),
        status: text("status", { enum: ["processed", "ignored", "failed"] }).notNull(),
        detail: text("detail"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("slack_event_delivery_unique").on(table.eventId)]
    );
export const githubWebhookDeliveries = pgTable(
      "github_webhook_deliveries",
      {
        id: serial("id").primaryKey(),
        deliveryId: varchar("deliveryId", { length: 64 }).notNull(),
        event: varchar("event", { length: 60 }).notNull(),
        action: varchar("action", { length: 60 }),
        repoFullName: varchar("repoFullName", { length: 200 }),
        projectId: integer("projectId"),
        status: text("status", { enum: ["processed", "ignored", "failed"] }).notNull(),
        detail: text("detail"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [
        uniqueIndex("github_webhook_delivery_unique").on(table.deliveryId),
        index("github_webhook_delivery_project_idx").on(table.projectId)
      ]
    );
export const githubPullRequests = pgTable(
      "github_pull_requests",
      {
        id: serial("id").primaryKey(),
        projectId: integer("projectId").notNull(),
        number: integer("number").notNull(),
        title: varchar("title", { length: 300 }).notNull(),
        state: text("state", { enum: ["open", "closed", "merged"] }).default("open").notNull(),
        author: varchar("author", { length: 80 }),
        htmlUrl: varchar("htmlUrl", { length: 500 }),
        headRef: varchar("headRef", { length: 200 }),
        baseRef: varchar("baseRef", { length: 200 }),
        githubCreatedAt: timestamp("githubCreatedAt"),
        githubUpdatedAt: timestamp("githubUpdatedAt")
      },
      (table) => [uniqueIndex("github_pull_requests_project_number_unique").on(table.projectId, table.number)]
    );
export const githubIssues = pgTable(
      "github_issues",
      {
        id: serial("id").primaryKey(),
        projectId: integer("projectId").notNull(),
        number: integer("number").notNull(),
        title: varchar("title", { length: 300 }).notNull(),
        state: text("state", { enum: ["open", "closed"] }).default("open").notNull(),
        author: varchar("author", { length: 80 }),
        labels: varchar("labels", { length: 300 }),
        htmlUrl: varchar("htmlUrl", { length: 500 }),
        githubCreatedAt: timestamp("githubCreatedAt"),
        githubUpdatedAt: timestamp("githubUpdatedAt")
      },
      (table) => [uniqueIndex("github_issues_project_number_unique").on(table.projectId, table.number)]
    );
export const githubOrgRequests = pgTable("github_org_requests", {
      id: serial("id").primaryKey(),
      userId: integer("userId").notNull(),
      message: text("message"),
      status: text("status", { enum: ["pending", "approved", "rejected"] }).default("pending").notNull(),
      reviewedBy: integer("reviewedBy"),
      reviewNote: text("reviewNote"),
      createdAt: timestamp("createdAt").defaultNow().notNull(),
      reviewedAt: timestamp("reviewedAt")
    }, (table) => [
      uniqueIndex("github_org_requests_pending_unique").on(table.userId).where(sql`"status" = 'pending'`),
      index("github_org_requests_status_idx").on(table.status, table.createdAt)
    ]);
export const kanbanCards = pgTable(
      "kanban_cards",
      {
        id: serial("id").primaryKey(),
        projectId: integer("projectId").notNull(),
        title: varchar("title", { length: 200 }).notNull(),
        body: text("body"),
        column: text("column", { enum: ["backlog", "todo", "in_progress", "review", "done"] }).default("backlog").notNull(),
        issueNumber: integer("issueNumber"),
        prNumber: integer("prNumber"),
        sortOrder: integer("sortOrder").default(0).notNull(),
        createdBy: integer("createdBy").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [index("kanban_cards_project_idx").on(table.projectId, table.column)]
    );
export const judgeRubricVersions = pgTable(
      "judge_rubric_versions",
      {
        id: serial("id").primaryKey(),
        questionId: integer("questionId"),
        version: integer("version").default(1).notNull(),
        rubric: text("rubric").notNull(),
        createdBy: integer("createdBy"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("judge_rubric_question_idx").on(table.questionId)]
    );
export const judgeEvaluations = pgTable(
      "judge_evaluations",
      {
        id: serial("id").primaryKey(),
        submissionId: integer("submissionId").notNull(),
        questionId: integer("questionId").notNull(),
        rubricVersionId: integer("rubricVersionId"),
        evaluationVersion: varchar("evaluationVersion", { length: 40 }).notNull(),
        modelIdentifier: varchar("modelIdentifier", { length: 120 }),
        questionType: varchar("questionType", { length: 40 }).notNull(),
        route: varchar("route", { length: 20 }).notNull(),
        deterministicResults: jsonb("deterministicResults").$type(),
        criterionScores: jsonb("criterionScores").$type(),
        totalScore: integer("totalScore"),
        maxScore: integer("maxScore"),
        validationFlags: jsonb("validationFlags").$type(),
        reviewStatus: text("reviewStatus", { enum: ["none", "pending", "in_review", "reviewed"] }).default("none").notNull(),
        shadow: boolean("shadow").default(false).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("judge_eval_submission_idx").on(table.submissionId), index("judge_eval_question_idx").on(table.questionId)]
    );
export const judgeBenchmarkDatasets = pgTable(
      "judge_benchmark_datasets",
      {
        id: serial("id").primaryKey(),
        name: varchar("name", { length: 160 }).notNull(),
        description: text("description"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      }
    );
export const judgeBenchmarkCases = pgTable(
      "judge_benchmark_cases",
      {
        id: serial("id").primaryKey(),
        datasetId: integer("datasetId").notNull(),
        submissionId: integer("submissionId"),
        questionId: integer("questionId").notNull(),
        referenceScore: integer("referenceScore").notNull(),
        notes: text("notes"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("judge_benchmark_dataset_idx").on(table.datasetId)]
    );
export const judgeShadowResults = pgTable(
      "judge_shadow_results",
      {
        id: serial("id").primaryKey(),
        evaluationId: integer("evaluationId").notNull(),
        liveScore: integer("liveScore"),
        shadowScore: integer("shadowScore"),
        agreement: boolean("agreement"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("judge_shadow_eval_idx").on(table.evaluationId)]
    );
export const judgeAppeals = pgTable(
      "judge_appeals",
      {
        id: serial("id").primaryKey(),
        evaluationId: integer("evaluationId").notNull(),
        userId: integer("userId").notNull(),
        reason: text("reason").notNull(),
        status: text("status", { enum: ["open", "reviewing", "resolved", "dismissed"] }).default("open").notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull(),
        resolvedAt: timestamp("resolvedAt")
      },
      (table) => [index("judge_appeals_eval_idx").on(table.evaluationId)]
    );
export const judgeReviewDecisions = pgTable(
      "judge_review_decisions",
      {
        id: serial("id").primaryKey(),
        evaluationId: integer("evaluationId").notNull(),
        reviewerId: integer("reviewerId").notNull(),
        decision: text("decision", { enum: ["uphold", "override", "refer"] }).notNull(),
        score: integer("score"),
        notes: text("notes"),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("judge_review_eval_idx").on(table.evaluationId)]
    );
export const aiDailyUsage = pgTable(
      "ai_daily_usage",
      {
        id: serial("id").primaryKey(),
        userId: integer("userId").notNull(),
        day: varchar("day", { length: 10 }).notNull(),
        tokens: integer("tokens").default(0).notNull(),
        requests: integer("requests").default(0).notNull(),
        reserved: integer("reserved").default(0).notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      },
      (table) => [uniqueIndex("ai_daily_usage_user_day_unique").on(table.userId, table.day), index("ai_daily_usage_user_idx").on(table.userId)]
    );
export const aiReservations = pgTable(
      "ai_reservations",
      {
        id: varchar("id", { length: 64 }).primaryKey(),
        userId: integer("userId").notNull(),
        amount: integer("amount").default(0).notNull(),
        createdAt: timestamp("createdAt").defaultNow().notNull()
      },
      (table) => [index("ai_reservations_user_idx").on(table.userId)]
    );
export const aiStorageQuotas = pgTable(
      "ai_storage_quotas",
      {
        userId: integer("userId").primaryKey(),
        bytesUsed: bigint("bytesUsed", { mode: "number" }).default(0).notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      }
    );
export const aiGlobalState = pgTable("ai_global_state", {
      id: integer("id").primaryKey(),
      requests: integer("requests").default(0).notNull(),
      concurrency: integer("concurrency").default(0).notNull(),
      queueSize: integer("queueSize").default(0).notNull(),
      updatedAt: timestamp("updatedAt").defaultNow().notNull()
    });
export const aiProviderState = pgTable(
      "ai_provider_state",
      {
        provider: varchar("provider", { length: 32 }).primaryKey(),
        concurrency: integer("concurrency").default(0).notNull(),
        requests: jsonb("requests").$type().default([]).notNull(),
        updatedAt: timestamp("updatedAt").defaultNow().notNull()
      }
    );

/* ------------------------------------------------------------------ Progression: XP ledger and rules */

export const xpLedger = pgTable(
  "xp_ledger",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull(),
    activityType: varchar("activityType", { length: 64 }).notNull(),
    activityRef: varchar("activityRef", { length: 128 }).notNull(),
    amount: integer("amount").notNull(),
    category: varchar("category", { length: 32 }).notNull(),
    idempotencyKey: varchar("idempotencyKey", { length: 128 }).notNull().unique(),
    ruleVersion: varchar("ruleVersion", { length: 32 }).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    seasonId: integer("seasonId"),
    reversedBy: integer("reversedBy"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [
    index("xp_ledger_user_idx").on(table.userId),
    index("xp_ledger_activity_idx").on(table.activityType, table.activityRef),
    index("xp_ledger_created_idx").on(table.createdAt),
  ],
);

export type XpLedgerEntry = typeof xpLedger.$inferSelect;
export type InsertXpLedgerEntry = typeof xpLedger.$inferInsert;

export const xpRules = pgTable("xp_rules", {
  activityType: varchar("activityType", { length: 64 }).primaryKey(),
  amount: integer("amount").notNull(),
  category: varchar("category", { length: 32 }).notNull(),
  ruleVersion: varchar("ruleVersion", { length: 32 }).notNull(),
  active: boolean("active").default(true).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

/* ------------------------------------------------------------------ Progression: achievements */

export const achievementDefinitions = pgTable(
  "achievement_definitions",
  {
    id: serial("id").primaryKey(),
    key: varchar("key", { length: 64 }).notNull().unique(),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description").notNull(),
    category: varchar("category", { length: 32 }).notNull(),
    icon: varchar("icon", { length: 32 }).default("star").notNull(),
    tier: text("tier", { enum: ["bronze", "silver", "gold", "platinum", "diamond"] }).notNull(),
    criteria: jsonb("criteria").$type<unknown>().notNull(),
    rewardXp: integer("rewardXp").default(0).notNull(),
    visibility: text("visibility", { enum: ["public", "hidden"] }).default("public").notNull(),
    active: boolean("active").default(true).notNull(),
    version: integer("version").default(1).notNull(),
    seasonRestricted: boolean("seasonRestricted").default(false).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  (table) => [index("achievement_defs_category_idx").on(table.category)],
);

export type AchievementDefinition = typeof achievementDefinitions.$inferSelect;

export const memberAchievements = pgTable(
  "member_achievements",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull(),
    achievementKey: varchar("achievementKey", { length: 64 }).notNull(),
    tier: text("tier", { enum: ["bronze", "silver", "gold", "platinum", "diamond"] }).notNull(),
    unlockedAt: timestamp("unlockedAt").defaultNow().notNull(),
    bonusXp: integer("bonusXp").default(0).notNull(),
    seasonId: integer("seasonId"),
    idempotencyKey: varchar("idempotencyKey", { length: 128 }).notNull().unique(),
  },
  (table) => [
    uniqueIndex("member_achievement_user_key_tier_unique").on(table.userId, table.achievementKey, table.tier),
    index("member_achievement_user_idx").on(table.userId),
  ],
);

export type MemberAchievement = typeof memberAchievements.$inferSelect;

/* ------------------------------------------------------------------ Progression: streaks */

export const memberStreaks = pgTable("member_streaks", {
  userId: integer("userId").primaryKey(),
  currentStreak: integer("currentStreak").default(0).notNull(),
  longestStreak: integer("longestStreak").default(0).notNull(),
  lastQualifiedDate: timestamp("lastQualifiedDate"),
  timezone: varchar("timezone", { length: 64 }).default("UTC").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().notNull(),
});

export type MemberStreak = typeof memberStreaks.$inferSelect;

export const streakDays = pgTable(
  "streak_days",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull(),
    day: timestamp("day").notNull(),
  },
  (table) => [
    uniqueIndex("streak_days_user_day_unique").on(table.userId, table.day),
    index("streak_days_user_idx").on(table.userId),
  ],
);

export type StreakDay = typeof streakDays.$inferSelect;

/* ------------------------------------------------------------------ Progression: quests and seasons */

export const quests = pgTable(
  "quests",
  {
    id: serial("id").primaryKey(),
    key: varchar("key", { length: 64 }).notNull().unique(),
    title: varchar("title", { length: 160 }).notNull(),
    description: text("description"),
    cadence: text("cadence", { enum: ["daily", "weekly", "seasonal"] }).notNull(),
    activityType: varchar("activityType", { length: 64 }).notNull(),
    targetCount: integer("targetCount").notNull().default(1),
    rewardXp: integer("rewardXp").notNull().default(0),
    active: boolean("active").default(true).notNull(),
    seasonId: integer("seasonId"),
    startsAt: timestamp("startsAt"),
    endsAt: timestamp("endsAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  (table) => [index("quests_cadence_idx").on(table.cadence), index("quests_active_idx").on(table.active)],
);

export type Quest = typeof quests.$inferSelect;
export type InsertQuest = typeof quests.$inferInsert;

export const memberQuestProgress = pgTable(
  "member_quest_progress",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull(),
    questId: integer("questId").notNull(),
    periodKey: varchar("periodKey", { length: 32 }).notNull(),
    progress: integer("progress").default(0).notNull(),
    completed: boolean("completed").default(false).notNull(),
    claimed: boolean("claimed").default(false).notNull(),
    claimedAt: timestamp("claimedAt"),
    claimIdempotencyKey: varchar("claimIdempotencyKey", { length: 128 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("member_quest_user_quest_period_unique").on(table.userId, table.questId, table.periodKey),
    index("member_quest_user_idx").on(table.userId),
  ],
);

export type MemberQuestProgress = typeof memberQuestProgress.$inferSelect;

export const seasons = pgTable("seasons", {
  id: serial("id").primaryKey(),
  key: varchar("key", { length: 64 }).notNull().unique(),
  name: varchar("name", { length: 160 }).notNull(),
  startsAt: timestamp("startsAt").notNull(),
  endsAt: timestamp("endsAt").notNull(),
  active: boolean("active").default(true).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Season = typeof seasons.$inferSelect;

export const seasonalProgress = pgTable(
  "seasonal_progress",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull(),
    seasonId: integer("seasonId").notNull(),
    xp: integer("xp").default(0).notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("seasonal_progress_user_season_unique").on(table.userId, table.seasonId),
    index("seasonal_progress_season_idx").on(table.seasonId),
  ],
);

export type SeasonalProgress = typeof seasonalProgress.$inferSelect;

/* ------------------------------------------------------------------ Progression: cosmetic rewards */

export const rewardUnlocks = pgTable(
  "reward_unlocks",
  {
    id: serial("id").primaryKey(),
    userId: integer("userId").notNull(),
    rewardKey: varchar("rewardKey", { length: 64 }).notNull(),
    rewardType: text("rewardType", { enum: ["frame", "title", "showcase", "effect", "badge", "decoration"] }).notNull(),
    unlockedAt: timestamp("unlockedAt").defaultNow().notNull(),
    equipped: boolean("equipped").default(false).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  },
  (table) => [
    uniqueIndex("reward_unlocks_user_key_unique").on(table.userId, table.rewardKey),
    index("reward_unlocks_user_idx").on(table.userId),
    index("reward_unlocks_type_idx").on(table.rewardType),
  ],
);

export type RewardUnlock = typeof rewardUnlocks.$inferSelect;

export const workspaces = pgTable(
  "workspaces",
  {
    id: serial("id").primaryKey(),
    name: varchar("name", { length: 120 }).notNull(),
    slug: varchar("slug", { length: 80 }).notNull().unique(),
    description: text("description"),
    ownerId: integer("ownerId").notNull(),
    createdBy: integer("createdBy").notNull(),
    status: text("status").default("active").notNull(),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().notNull(),
  },
  (table) => [index("workspaces_owner_idx").on(table.ownerId)],
);

/** Phase 1: stored results of keyed mutations, replayed for a retry. */
export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    key: varchar("key", { length: 128 }).notNull(),
    scope: varchar("scope", { length: 200 }).notNull(),
    requestHash: varchar("requestHash", { length: 64 }).notNull(),
    status: varchar("status", { length: 16 }).default("in_progress").notNull(),
    response: jsonb("response"),
    requestId: varchar("requestId", { length: 128 }),
    createdAt: timestamp("createdAt", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expiresAt", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.scope, table.key] }),
    index("idempotency_keys_expires_idx").on(table.expiresAt),
  ],
);

/* ------------------------------------------------------------------ Type exports */

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type Profile = typeof profiles.$inferSelect;
export type InsertProfile = typeof profiles.$inferInsert;
