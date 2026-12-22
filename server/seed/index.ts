import { eq, inArray } from "drizzle-orm";
import {
  clubEvents,
  comments,
  communities,
  communityMemberships,
  contestRegistrations,
  contests,
  contestStandings,
  enrollments,
  eventRegistrations,
  learningPaths,
  lessonProgress,
  lessons,
  notifications,
  postVotes,
  posts,
  practiceSubmissions,
  problems,
  profiles,
  projects,
  releases,
  resources,
  seedMeta,
  users,
} from "../../drizzle/schema";
import { getDb } from "../db";
// service: the seed task writes rows for many members in one go.
import { withServiceAccess } from "../_core/userScope";
import {
  communities as seedCommunities,
  contests as seedContests,
  events as seedEvents,
  members,
  paths as seedPaths,
  posts as seedPosts,
  problems as seedProblems,
  projects as seedProjects,
  releases as seedReleases,
  resources as seedResources,
  SEED_VERSION,
  standings as seedStandings,
} from "./content";

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);
const daysFromNow = (days: number, hour = 16) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

export async function seedDatabase(): Promise<{ seeded: boolean; version: string }> {
  return withServiceAccess(async () => {
  const db = await getDb();
  if (!db) return { seeded: false, version: SEED_VERSION };

  const existing = await db
    .select()
    .from(seedMeta)
    .where(eq(seedMeta.key, "content_version"))
    .limit(1);
  if (existing[0]?.value === SEED_VERSION) {
    return { seeded: false, version: SEED_VERSION };
  }

  await db.transaction(async (tx) => {
    /* ---------------------------------------------------------------- members */
    const memberIds = new Map<string, number>();
    for (const member of members) {
      const openId = `seed:${member.username}`;
      await tx
        .insert(users)
        .values({
          openId,
          name: member.displayName,
          email: `${member.username}@mangucodes.local`,
          loginMethod: "seed",
          role: member.role,
          createdAt: hoursAgo(24 * 120),
          lastSignedIn: hoursAgo(6),
        })
        .onConflictDoUpdate({ target: users.openId, set: { name: member.displayName } });

      const [user] = await tx.select().from(users).where(eq(users.openId, openId)).limit(1);
      if (!user) continue;
      memberIds.set(member.username, user.id);

      await tx
        .insert(profiles)
        .values({
          userId: user.id,
          displayName: member.displayName,
          username: member.username,
          bio: member.bio,
          skillLevel: member.skillLevel,
          interests: member.interests,
          avatar: member.avatar,
          dailyGoal: 1,
          staffRole: member.staffRole,
          onboarded: true,
          createdAt: hoursAgo(24 * 110),
        })
        .onConflictDoUpdate({ target: profiles.userId,
          set: {
            displayName: member.displayName,
            bio: member.bio,
            skillLevel: member.skillLevel,
            interests: member.interests,
            avatar: member.avatar,
            staffRole: member.staffRole,
          },
        });
    }

    /* ------------------------------------------------------------- communities */
    const communityIds = new Map<string, number>();
    for (const [index, community] of seedCommunities.entries()) {
      await tx
        .insert(communities)
        .values({ ...community, sortOrder: index })
        .onConflictDoUpdate({ target: communities.slug,
          set: {
            name: community.name,
            description: community.description,
            icon: community.icon,
            category: community.category,
            rules: community.rules,
            sortOrder: index,
          },
        });
      const [row] = await tx
        .select()
        .from(communities)
        .where(eq(communities.slug, community.slug))
        .limit(1);
      if (row) communityIds.set(community.slug, row.id);
    }

    for (const member of members) {
      const userId = memberIds.get(member.username);
      const labId = communityIds.get("the-lab");
      if (!userId || !labId) continue;
      await tx
        .insert(communityMemberships)
        .values({ userId, communityId: labId })
        .onConflictDoUpdate({ target: [communityMemberships.userId, communityMemberships.communityId], set: { userId } });
    }

    /* ------------------------------------------------------------------ paths */
    const pathIds = new Map<string, number>();
    const lessonIds = new Map<string, number>();
    for (const [pathIndex, path] of seedPaths.entries()) {
      await tx
        .insert(learningPaths)
        .values({
          title: path.title,
          slug: path.slug,
          subject: path.subject,
          difficulty: path.difficulty,
          description: path.description,
          objectives: path.objectives,
          estHours: path.estHours,
          accent: path.accent,
          sortOrder: pathIndex,
          status: "published",
        })
        .onConflictDoUpdate({ target: learningPaths.slug,
          set: {
            title: path.title,
            subject: path.subject,
            difficulty: path.difficulty,
            description: path.description,
            objectives: path.objectives,
            estHours: path.estHours,
            accent: path.accent,
            sortOrder: pathIndex,
            status: "published",
          },
        });
      const [pathRow] = await tx
        .select()
        .from(learningPaths)
        .where(eq(learningPaths.slug, path.slug))
        .limit(1);
      if (!pathRow) continue;
      pathIds.set(path.slug, pathRow.id);

      for (const [lessonIndex, lesson] of path.lessons.entries()) {
        await tx
          .insert(lessons)
          .values({
            pathId: pathRow.id,
            title: lesson.title,
            slug: lesson.slug,
            sortOrder: lessonIndex,
            content: lesson.content,
            estMinutes: lesson.minutes,
            status: "published",
          })
          .onConflictDoUpdate({ target: [lessons.pathId, lessons.slug],
            set: {
              title: lesson.title,
              sortOrder: lessonIndex,
              content: lesson.content,
              estMinutes: lesson.minutes,
              status: "published",
            },
          });
        const [lessonRow] = await tx
          .select()
          .from(lessons)
          .where(eq(lessons.slug, lesson.slug))
          .limit(1);
        if (lessonRow) lessonIds.set(lesson.slug, lessonRow.id);
      }
    }

    /* --------------------------------------------------------------- contests */
    const contestIds = new Map<string, number>();
    for (const contest of seedContests) {
      const startsAt = daysFromNow(contest.startsInDays, 16);
      const endsAt = new Date(startsAt.getTime() + contest.durationHours * 60 * 60 * 1000);
      await tx
        .insert(contests)
        .values({
          title: contest.title,
          slug: contest.slug,
          description: contest.description,
          rules: contest.rules,
          startsAt,
          endsAt,
          status: contest.status,
        })
        .onConflictDoUpdate({ target: contests.slug,
          set: {
            title: contest.title,
            description: contest.description,
            rules: contest.rules,
            startsAt,
            endsAt,
            status: contest.status,
          },
        });
      const [row] = await tx
        .select()
        .from(contests)
        .where(eq(contests.slug, contest.slug))
        .limit(1);
      if (row) contestIds.set(contest.slug, row.id);
    }

    /* --------------------------------------------------------------- problems */
    const problemIds = new Map<string, number>();
    for (const problem of seedProblems) {
      const testCases = JSON.stringify(problem.testCases);
      await tx
        .insert(problems)
        .values({
          title: problem.title,
          slug: problem.slug,
          topic: problem.topic,
          difficulty: problem.difficulty,
          statement: problem.statement,
          inputSpec: problem.inputSpec,
          outputSpec: problem.outputSpec,
          constraints: problem.constraints,
          examples: problem.examples,
          hints: problem.hints,
          testCases,
          contestId: problem.contestSlug ? contestIds.get(problem.contestSlug) ?? null : null,
          status: "published",
        })
        .onConflictDoUpdate({ target: problems.slug,
          set: {
            title: problem.title,
            topic: problem.topic,
            difficulty: problem.difficulty,
            statement: problem.statement,
            inputSpec: problem.inputSpec,
            outputSpec: problem.outputSpec,
            constraints: problem.constraints,
            examples: problem.examples,
            hints: problem.hints,
            testCases,
            contestId: problem.contestSlug ? contestIds.get(problem.contestSlug) ?? null : null,
            status: "published",
          },
        });
      const [row] = await tx
        .select()
        .from(problems)
        .where(eq(problems.slug, problem.slug))
        .limit(1);
      if (row) problemIds.set(problem.slug, row.id);
    }

    /* --------------------------------------------------------------- standings */
    for (const [contestSlug, rows] of Object.entries(seedStandings)) {
      const contestId = contestIds.get(contestSlug);
      if (!contestId) continue;
      const current = await tx
        .select()
        .from(contestStandings)
        .where(eq(contestStandings.contestId, contestId));
      if (current.length === 0) {
        await tx.insert(contestStandings).values(rows.map((row) => ({ ...row, contestId })));
      }
    }

    /* ---------------------------------------------------------------- projects */
    for (const project of seedProjects) {
      const userId = memberIds.get(project.owner);
      if (!userId) continue;
      await tx
        .insert(projects)
        .values({
          userId,
          title: project.title,
          slug: project.slug,
          summary: project.summary,
          description: project.description,
          techStack: project.techStack,
          repoUrl: project.repoUrl,
          demoUrl: project.demoUrl,
          status: project.status,
          openToCollab: project.openToCollab,
          createdAt: hoursAgo(24 * 40),
        })
        .onConflictDoUpdate({ target: projects.slug,
          set: {
            userId,
            title: project.title,
            summary: project.summary,
            description: project.description,
            techStack: project.techStack,
            repoUrl: project.repoUrl,
            demoUrl: project.demoUrl,
            status: project.status,
            openToCollab: project.openToCollab,
          },
        });
    }

    /* ------------------------------------------------------------------ events */
    const eventIds = new Map<string, number>();
    for (const event of seedEvents) {
      const startsAt = daysFromNow(event.startsInDays, event.startHour);
      const endsAt = new Date(startsAt.getTime() + event.durationHours * 60 * 60 * 1000);
      await tx
        .insert(clubEvents)
        .values({
          title: event.title,
          slug: event.slug,
          description: event.description,
          kind: event.kind,
          startsAt,
          endsAt,
          location: event.location,
          capacity: event.capacity,
          status: event.status,
        })
        .onConflictDoUpdate({ target: clubEvents.slug,
          set: {
            title: event.title,
            description: event.description,
            kind: event.kind,
            startsAt,
            endsAt,
            location: event.location,
            capacity: event.capacity,
            status: event.status,
          },
        });
      const [row] = await tx
        .select()
        .from(clubEvents)
        .where(eq(clubEvents.slug, event.slug))
        .limit(1);
      if (row) eventIds.set(event.slug, row.id);
    }

    /* ------------------------------------------------------------------ posts */
    const postIds = new Map<string, number>();
    for (const post of seedPosts) {
      const userId = memberIds.get(post.author);
      if (!userId) continue;
      const createdAt = hoursAgo(post.hoursAgo);
      const existingPost = await tx
        .select()
        .from(posts)
        .where(eq(posts.title, post.title))
        .limit(1);
      let postId = existingPost[0]?.id;
      if (!postId) {
        const [inserted] = await tx
          .insert(posts)
          .values({
            userId,
            communityId: communityIds.get(post.community) ?? null,
            title: post.title,
            body: post.body,
            kind: post.kind,
            code: post.code ?? null,
            language: post.language ?? null,
            tags: post.tags,
            pinned: post.pinned ?? false,
            createdAt,
          })
          .returning();
        postId = inserted.id;
      }
      postIds.set(post.title, postId);

      const existingComments = await tx
        .select()
        .from(comments)
        .where(eq(comments.postId, postId));
      if (existingComments.length === 0) {
        let acceptedId: number | null = null;
        for (const comment of post.comments) {
          const commentUserId = memberIds.get(comment.author);
          if (!commentUserId) continue;
          const [insertedComment] = await tx
            .insert(comments)
            .values({
              postId,
              userId: commentUserId,
              body: comment.body,
              createdAt: hoursAgo(comment.hoursAgo),
            })
            .returning();
          if (comment.accepted) acceptedId = insertedComment.id;
        }
        if (acceptedId) {
          await tx.update(posts).set({ acceptedCommentId: acceptedId }).where(eq(posts.id, postId));
        }
      }

      const existingVotes = await tx.select().from(postVotes).where(eq(postVotes.postId, postId));
      if (existingVotes.length === 0) {
        const voters = members
          .filter((member) => member.username !== post.author)
          .slice(0, post.votes);
        for (const voter of voters) {
          const voterId = memberIds.get(voter.username);
          if (!voterId) continue;
          await tx
            .insert(postVotes)
            .values({ postId, userId: voterId, value: 1, createdAt })
            .onConflictDoUpdate({ target: [postVotes.postId, postVotes.userId], set: { value: 1 } });
        }
      }
    }

    /* -------------------------------------------------------------- resources */
    for (const resource of seedResources) {
      const existingResource = await tx
        .select()
        .from(resources)
        .where(eq(resources.title, resource.title))
        .limit(1);
      if (!existingResource.length) {
        await tx.insert(resources).values({
          ...resource,
          tags: resource.tags ? JSON.stringify(resource.tags) : undefined,
          popularity: resource.popularity ?? 0,
        });
      }
    }

    for (const release of seedReleases) {
      const existingRelease = await tx
        .select()
        .from(releases)
        .where(eq(releases.version, release.version))
        .limit(1);
      if (!existingRelease.length) {
        await tx.insert(releases).values(release);
      }
    }

    /* ------------------------------------------------ seeded member activity */
    const allLessons = await tx.select().from(lessons);
    const allProblems = await tx.select().from(problems);
    const pathBySlug = new Map(seedPaths.map((p) => [p.slug, p]));

    for (const member of members) {
      const userId = memberIds.get(member.username);
      if (!userId) continue;

      const enrolledPaths = seedPaths.slice(0, Math.min(4, Math.ceil(member.lessons / 6)));
      for (const path of enrolledPaths) {
        const pathId = pathIds.get(path.slug);
        if (!pathId) continue;
        await tx
          .insert(enrollments)
          .values({ userId, pathId, createdAt: hoursAgo(24 * 30) })
          .onConflictDoUpdate({ target: [enrollments.userId, enrollments.pathId], set: { userId } });

        const pathLessons = allLessons
          .filter((l) => l.pathId === pathId)
          .sort((a, b) => a.sortOrder - b.sortOrder);
        const take = Math.min(pathLessons.length, Math.max(0, member.lessons - (enrolledPaths.indexOf(path) * 6)));
        for (let i = 0; i < take; i++) {
          const lesson = pathLessons[i];
          await tx
            .insert(lessonProgress)
            .values({
              userId,
              pathId,
              lessonId: lesson.id,
              createdAt: hoursAgo(24 * (10 - (i % 7)) + i),
            })
            .onConflictDoUpdate({ target: [lessonProgress.userId, lessonProgress.lessonId], set: { userId } });
        }
      }

      const solvedProblems = allProblems.slice(0, member.solved);
      for (const [index, problem] of solvedProblems.entries()) {
        await tx.insert(practiceSubmissions).values({
          userId,
          problemId: problem.id,
          problemTitle: problem.title,
          language: "python",
          code: "# Reviewed by a mentor during a lab session.\nprint('solution archived')\n",
          status: "reviewed",
          feedback: "Reviewed in the lab. Clean solution and sensible variable names.",
          score: 100,
          passed: 3,
          total: 3,
          createdAt: hoursAgo(24 * 8 + index),
        });
      }
    }

    /* -------------------------------------------------------- notifications */
    const victorId = memberIds.get("victor");
    if (victorId) {
      const existing = await tx
        .select()
        .from(notifications)
        .where(eq(notifications.userId, victorId))
        .limit(1);
      if (!existing.length) {
        await tx.insert(notifications).values({
          userId: victorId,
          title: "Welcome to the ManguCodes app",
          body: "Your profile is ready. Start with a path, solve a problem, or say hello in The Lab.",
          kind: "system",
          link: "/learn",
          read: false,
        });
      }
    }

    await tx
      .insert(seedMeta)
      .values({ key: "content_version", value: SEED_VERSION })
      .onConflictDoUpdate({ target: seedMeta.key, set: { value: SEED_VERSION } });
  });

  return { seeded: true, version: SEED_VERSION };
  });
}

export async function seedStatus() {
  const db = await getDb();
  if (!db) return { ready: false, version: null };
  const row = await db
    .select()
    .from(seedMeta)
    .where(eq(seedMeta.key, "content_version"))
    .limit(1);
  return { ready: row[0]?.value === SEED_VERSION, version: row[0]?.value ?? null };
}

export { SEED_VERSION };
