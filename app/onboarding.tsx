import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { startTransition, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";

import { BackBar, Button, Field, ProgressBar, Screen, Txt } from "@/components/kit";
import { AVATAR_KEYS, avatarFor, RADIUS } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";
import { isValidUsername, normalizeUsername } from "@/shared/password-policy";

const LEVELS = [
  { value: "beginner", label: "Beginner", body: "I have never written code." },
  { value: "developing", label: "Developing", body: "I know a little and want more." },
  { value: "intermediate", label: "Intermediate", body: "I can build small programs." },
  { value: "advanced", label: "Advanced", body: "I ship projects and help others." },
  { value: "expert", label: "Expert", body: "I mentor and build most weeks." },
] as const;

type Level = (typeof LEVELS)[number]["value"];

export default function Onboarding() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const styles = createStyles(C);
  const router = useRouter();
  const { user } = useAuth();
  const utils = trpc.useUtils();
  const existing = trpc.profile.me.useQuery(undefined, { enabled: Boolean(user), retry: false });
  const createProfile = trpc.profile.create.useMutation();

  const [step, setStep] = useState(0);
  const [displayName, setDisplayName] = useState(user?.name ?? "");
  const [username, setUsername] = useState((user?.name ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24));
  const [level, setLevel] = useState<Level>("beginner");
  const [interests, setInterests] = useState("");
  const [dailyGoal, setDailyGoal] = useState(1);
  const [avatar, setAvatar] = useState("bot");
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    const profile = existing.data?.profile;
    if (profile?.onboarded) router.replace("/(tabs)");
    else if (profile) {
      startTransition(() => {
      setDisplayName(profile.displayName);
      setUsername(profile.username);
      setLevel(profile.skillLevel);
      setInterests(profile.interests ?? "");
      setDailyGoal(profile.dailyGoal);
      setAvatar(profile.avatar);
      });
    }
  }, [existing.data, router]);

  const next = async () => {
    setError(null);
    if (step === 0) {
      if (displayName.trim().length < 2) return setError("Tell us your name (at least 2 characters).");
      const cleanUsername = normalizeUsername(username);
      if (!isValidUsername(cleanUsername)) return setError("Usernames need 3–30 letters, numbers or underscores.");
      setUsername(cleanUsername);
      setStep(1);
      return;
    }
    if (step === 1) {
      setStep(2);
      return;
    }
    try {
      await createProfile.mutateAsync({
        displayName: displayName.trim(),
        username: normalizeUsername(username),
        skillLevel: level,
        interests: interests.trim() || undefined,
        avatar,
        dailyGoal,
      });
      await utils.profile.me.invalidate();
      await utils.home.dashboard.invalidate();
      router.replace("/(tabs)");
    } catch (mutationError) {
      setError(getUserMessage(mutationError, "Could not save your profile. Try again."));
    }
  };

  return (
    <Screen responsive={responsive}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <BackBar
          onBack={() => (step > 0 ? setStep(step - 1) : router.replace("/welcome"))}
          right={<Txt variant="monoSm" color={C.faint}>0{step + 1} / 03</Txt>}
        />
        <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
          <ProgressBar value={(step / 3) * 100 + 8} color={C.cobalt} height={5} />
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 28, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {step === 0 ? (
            <>
              <Txt variant="label" color={C.cobalt}>YOUR PROFILE</Txt>
              <Txt variant="display" style={{ marginTop: 8 }}>Who are you?</Txt>
              <Txt variant="body" color={C.muted} style={{ marginTop: 8, maxWidth: 330 }}>
                This is how the club will know you in discussions, leaderboards and project pages.
              </Txt>
              <View style={{ gap: 18, marginTop: 26 }}>
                <Field label="Display name" value={displayName} onChangeText={setDisplayName} placeholder="e.g. Herman Mwangi" autoCapitalize="words" />
                <Field
                  label="Username"
                  value={username}
                  onChangeText={(value) => setUsername(value.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 30))}
                  placeholder="e.g. HMwangi"
                  autoCapitalize="none"
                  autoCorrect={false}
                  hint="Uppercase and lowercase letters are accepted; your profile link is saved in lowercase."
                />
                <View style={{ flexDirection: "row", gap: 10, backgroundColor: C.limeSoft, borderRadius: RADIUS.md, padding: 12 }}>
                  <Feather name="info" size={15} color={C.ink} style={{ marginTop: 2 }} />
                  <Txt variant="caption" color={C.ink} style={{ flex: 1, lineHeight: 18 }}>
                    Use a name your teachers and clubmates will recognise. You can change it later in Settings.
                  </Txt>
                </View>
              </View>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <Txt variant="label" color={C.cobalt}>WHERE YOU ARE</Txt>
              <Txt variant="display" style={{ marginTop: 8 }}>How much code?</Txt>
              <Txt variant="body" color={C.muted} style={{ marginTop: 8 }}>
                No wrong answer. This helps us suggest the right starting path.
              </Txt>
              <View style={{ gap: 9, marginTop: 22 }}>
                {LEVELS.map((option) => {
                  const active = level === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      onPress={() => setLevel(option.value)}
                      style={({ pressed }) => [
                        styles.levelRow,
                        active && { backgroundColor: C.cobaltSoft, borderColor: C.cobalt },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <View style={{ flex: 1 }}>
                        <Txt variant="bodyBold" color={active ? C.cobalt : C.ink}>{option.label}</Txt>
                        <Txt variant="caption" color={active ? C.inkSoft : C.muted} style={{ marginTop: 2 }}>{option.body}</Txt>
                      </View>
                      <View style={[styles.radio, active && { backgroundColor: C.cobalt, borderColor: C.cobalt }]}>
                        {active ? <Feather name="check" size={13} color={C.onAccent} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
              <View style={{ marginTop: 22 }}>
                <Field
                  label="What are you into? (optional)"
                  value={interests}
                  onChangeText={setInterests}
                  placeholder="Python, robotics, web apps…"
                  hint="Comma-separated. We use this to recommend paths and projects."
                />
              </View>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <Txt variant="label" color={C.cobalt}>YOUR RHYTHM</Txt>
              <Txt variant="display" style={{ marginTop: 8 }}>Pick a daily goal.</Txt>
              <Txt variant="body" color={C.muted} style={{ marginTop: 8 }}>
                Small and steady beats one heroic night. You can change this any time.
              </Txt>
              <View style={{ flexDirection: "row", gap: 8, marginTop: 20 }}>
                {[1, 2, 3, 4, 5].map((goal) => (
                  <Pressable
                    key={goal}
                    onPress={() => setDailyGoal(goal)}
                    style={({ pressed }) => [
                      styles.goal,
                      dailyGoal === goal && { backgroundColor: C.lime, borderColor: C.lime },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Txt variant="title" color={dailyGoal === goal ? C.onAccent : C.ink} style={{ fontSize: 24, lineHeight: 28 }}>{goal}</Txt>
                    <Txt variant="label" color={dailyGoal === goal ? C.onAccent : C.muted}>A DAY</Txt>
                  </Pressable>
                ))}
              </View>
              <Txt variant="caption" color={C.faint} style={{ marginTop: 8 }}>
                A lesson or a reviewed problem counts once.
              </Txt>

              <Txt variant="label" color={C.cobalt} style={{ marginTop: 28 }}>CHOOSE A MARK</Txt>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 12 }}>
                {AVATAR_KEYS.map((key) => {
                  const spec = avatarFor(key);
                  const active = avatar === key;
                  return (
                    <Pressable
                      key={key}
                      onPress={() => setAvatar(key)}
                      style={({ pressed }) => [
                        styles.avatarChoice,
                        { backgroundColor: spec.bg },
                        active && { borderColor: C.cobalt, borderWidth: 2.5 },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Txt style={{ fontSize: 25, lineHeight: 32 }}>{spec.emoji}</Txt>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          {error ? (
            <View style={{ marginTop: 18, backgroundColor: C.redSoft, borderRadius: RADIUS.md, padding: 12 }}>
              <Txt variant="caption" color={C.red}>{error}</Txt>
            </View>
          ) : null}

          <View style={{ marginTop: 30 }}>
            <Button
              title={step === 2 ? "Enter the club" : "Continue"}
              icon={step === 2 ? "arrow-right" : "arrow-right"}
              onPress={next}
              loading={createProfile.isPending}
            />
            {step === 2 ? (
              <Txt variant="caption" color={C.faint} center style={{ marginTop: 10 }}>
                You can update everything later from your profile.
              </Txt>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const createStyles = (C: ReturnType<typeof useDesignColors>) => ({
  levelRow: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 12,
    borderWidth: 1,
    borderColor: C.lineDark,
    borderRadius: RADIUS.md,
    padding: 14,
    backgroundColor: C.cream,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: C.lineDark,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  goal: {
    flex: 1,
    borderWidth: 1,
    borderColor: C.lineDark,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
    alignItems: "center" as const,
    gap: 2,
    backgroundColor: C.cream,
  },
  avatarChoice: {
    width: 58,
    height: 58,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
});
