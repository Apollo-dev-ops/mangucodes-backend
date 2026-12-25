/**
 * Miko Proactive Assistance
 *
 * Detects situations where Miko can proactively help, while respecting
 * user preferences, avoiding repeated suggestions, and never executing
 * consequential actions without confirmation.
 */

export type ProactiveSuggestion = {
  id: string;
  kind: "practice" | "contest_prep" | "troubleshoot" | "feature" | "reminder";
  title: string;
  body: string;
  route?: string;
  createdAt: Date;
};

export type ProactivePrefs = {
  enabled: boolean;
  allowPractice: boolean;
  allowContestPrep: boolean;
  allowTroubleshoot: boolean;
  allowFeatureHints: boolean;
};

const DEFAULT_PREFS: ProactivePrefs = {
  enabled: true,
  allowPractice: true,
  allowContestPrep: true,
  allowTroubleshoot: true,
  allowFeatureHints: true,
};

// In-memory dedup: suggestion id -> last shown timestamp
const shown = new Map<string, number>();
const DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000;

export function defaultPrefs(): ProactivePrefs {
  return { ...DEFAULT_PREFS };
}

function wasShownRecently(id: string): boolean {
  const ts = shown.get(id);
  if (!ts) return false;
  return Date.now() - ts < DEDUP_WINDOW_MS;
}

function markShown(id: string): void {
  shown.set(id, Date.now());
}

export function resetProactiveState(): void {
  shown.clear();
}

export function suggestPracticeAfterLesson(
  prefs: ProactivePrefs,
  userId: number,
  lessonId: number,
  topic?: string,
): ProactiveSuggestion | null {
  if (!prefs.enabled || !prefs.allowPractice) return null;
  const id = `practice:${userId}:${lessonId}`;
  if (wasShownRecently(id)) return null;
  markShown(id);
  return {
    id,
    kind: "practice",
    title: "Practice what you just learned",
    body: topic ? `Try a practice problem on ${topic} to reinforce this lesson.` : "Try a practice problem to reinforce this lesson.",
    route: "/practice",
    createdAt: new Date(),
  };
}

export function suggestContestPrep(
  prefs: ProactivePrefs,
  userId: number,
  contestId: number,
  contestTitle: string,
): ProactiveSuggestion | null {
  if (!prefs.enabled || !prefs.allowContestPrep) return null;
  const id = `contest:${userId}:${contestId}`;
  if (wasShownRecently(id)) return null;
  markShown(id);
  return {
    id,
    kind: "contest_prep",
    title: `Prepare for ${contestTitle}`,
    body: "Review relevant learning paths and practice problems before the contest starts.",
    route: "/contests",
    createdAt: new Date(),
  };
}

export function offerTroubleshooting(
  prefs: ProactivePrefs,
  userId: number,
  errorCode: string,
): ProactiveSuggestion | null {
  if (!prefs.enabled || !prefs.allowTroubleshoot) return null;
  const id = `trouble:${userId}:${errorCode}`;
  if (wasShownRecently(id)) return null;
  markShown(id);
  return {
    id,
    kind: "troubleshoot",
    title: "Need help with this error?",
    body: "Miko can explain the error and suggest a fix.",
    createdAt: new Date(),
  };
}

export function suggestFeature(
  prefs: ProactivePrefs,
  userId: number,
  featureId: string,
  featureName: string,
): ProactiveSuggestion | null {
  if (!prefs.enabled || !prefs.allowFeatureHints) return null;
  const id = `feature:${userId}:${featureId}`;
  if (wasShownRecently(id)) return null;
  markShown(id);
  return {
    id,
    kind: "feature",
    title: `Try ${featureName}`,
    body: `You might find ${featureName} useful for what you are doing.`,
    createdAt: new Date(),
  };
}
