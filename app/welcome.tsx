import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Button, Chip, Field, Screen, Segmented, Txt } from "@/components/kit";
import { BrandMark } from "@/components/brand-mark";
import { F } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import * as Api from "@/lib/_core/api";
import { trpc } from "@/lib/trpc";
import { assessPassword, isValidUsername, normalizeUsername, passwordPolicyMessage } from "@/shared/password-policy";
import { FORM_OPTIONS } from "@/shared/registration";
import { admissionNumberError, normalizeAdmissionNumber } from "@/shared/admission-number";

const POINTS: { icon: keyof typeof Feather.glyphMap; title: string; body: string }[] = [
  { icon: "book-open", title: "Learn from the club", body: "Lesson paths written by ManguCodes mentors, from your first print() to algorithms." },
  { icon: "code", title: "Practice with a real judge", body: "Write Python, JavaScript, C++ and more. Hidden tests check your work in seconds." },
  { icon: "users", title: "Build with your people", body: "Contests, hack nights, project showcases and a community that ships together." },
];

export default function Welcome() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { isDesktop } = responsive;
  const gutter = responsive.isMobile ? 20 : 32;
  const router = useRouter();
  const { user, refresh } = useAuth();
  const [mode, setMode] = useState("login");
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [form, setForm] = useState<string>(FORM_OPTIONS[0]);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [verificationNeeded, setVerificationNeeded] = useState(false);
  const [resending, setResending] = useState(false);
  const passwordAssessment = assessPassword(password);

  const paths = trpc.learn.paths.useQuery();
  const problems = trpc.practice.problems.useQuery({ limit: 1 });
  const rooms = trpc.live.list.useQuery(undefined, { refetchInterval: 60000 });
  const liveCount = (rooms.data ?? []).filter((room) => room.status === "open").length;

  React.useEffect(() => { if (user) router.replace("/"); }, [user, router]);

  const submit = async () => {
    setBusy(true); setError(""); setMessage(""); setVerificationNeeded(false);
    try {
      if (mode === "register") {
        const cleanUsername = normalizeUsername(username);
        if (!isValidUsername(cleanUsername)) throw new Error("Username must be 3–30 letters, numbers or underscores.");
        const passwordError = passwordPolicyMessage(password);
        if (passwordError) throw new Error(passwordError);
        const normalizedAdmission = normalizeAdmissionNumber(admissionNumber);
        const admissionError = admissionNumberError(normalizedAdmission);
        if (admissionError) throw new Error(admissionError);
        const result = await Api.registerAccount({ username: cleanUsername, email: email.trim(), password, admissionNumber: normalizedAdmission, form });
        setMessage(result.message); setMode("login"); setIdentifier(cleanUsername); setPassword("");
      } else {
        await Api.loginAccount({ identifier: identifier.trim(), password });
        const sessionVerified = await refresh();
        if (!sessionVerified) {
          setError("Your sign-in was accepted, but we couldn't confirm your app session. Check your connection and try again; you don't need to reset your password again.");
          return;
        }
        router.replace("/");
      }
    } catch (e) {
      const err = e instanceof Error ? e : new Error("We couldn't complete that request. Please try again.");
      if (err instanceof Api.ApiError && err.code === "EMAIL_NOT_VERIFIED") { setMessage(getUserMessage(err)); setVerificationNeeded(true); }
      else setError(getUserMessage(err, "We couldn't sign you in. Check your details and try again."));
    } finally { setBusy(false); }
  };

  const status = busy ? { label: "Sending", bg: C.warningSurface, fg: C.warning, dot: C.warning } : error ? { label: "Error", bg: C.redSoft, fg: C.red, dot: C.red } : message ? { label: "Info", bg: C.primarySoft, fg: C.primary, dot: C.primary } : { label: "Open", bg: C.greenSoft, fg: C.green, dot: C.green };

  const masthead = (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 0 }}>
        <BrandMark size={36} />
        <Txt variant="label" style={{ letterSpacing: 2 }}>ManguCodes</Txt>
      </View>
      <Txt variant="monoSm" color={C.muted}>EST. 2024</Txt>
    </View>
  );

  const manifesto = (
    <View style={{ marginTop: isDesktop ? 40 : 28 }}>
      <Txt variant="label" color={C.primary} style={{ marginBottom: 12 }}>Mang&apos;u High School · Kenya</Txt>
      <Txt variant="display">Learn code.</Txt>
      <View style={{ flexDirection: "row", alignItems: "baseline", flexWrap: "wrap", columnGap: 10 }}>
        <Txt variant="display">Build</Txt>
        <View>
          <View
            pointerEvents="none"
            style={{ position: "absolute", left: -3, right: -3, bottom: 5, height: 10, borderRadius: 3, backgroundColor: (C as any)["accent-300"] ?? C.accent, opacity: 0.55, transform: [{ rotate: "-0.8deg" }] }}
          />
          <Txt variant="display" style={{ fontFamily: F.italic, color: C.primary }}>things.</Txt>
        </View>
      </View>
      <Txt variant="display">Together.</Txt>
      <Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 14, maxWidth: 480 }}>
        The official app of the ManguCodes coding club. Built by members, for members. Pick a path, face the judge, ship with your people.
      </Txt>
    </View>
  );

  const pillars = (
    <View style={{ marginTop: isDesktop ? 36 : 28, gap: 14 }}>
      {POINTS.map((point, index) => (
        <View key={point.title} style={{ flexDirection: "row", gap: 12 }}>
          <Txt variant="monoSm" color={C.primary} style={{ width: 22, paddingTop: 3 }}>{String(index + 1).padStart(2, "0")}</Txt>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="bodyBold">{point.title}</Txt>
            <Txt variant="caption" color={C.muted} style={{ marginTop: 2 }}>{point.body}</Txt>
          </View>
        </View>
      ))}
    </View>
  );

  const stats = [
    { value: paths.data ? String(paths.data.length) : "—", label: "Paths" },
    { value: problems.data ? String(problems.data.total) : "—", label: "Problems" },
    { value: rooms.data ? String(liveCount) : "—", label: "Live rooms" },
  ];

  const statBar = (
    <View style={{ flexDirection: "row", marginTop: isDesktop ? 40 : 28, borderTopWidth: 1, borderColor: C.line }}>
      {stats.map((stat, index) => (
        <View key={stat.label} style={{ flex: 1, paddingTop: 14, paddingLeft: index > 0 ? 14 : 0, borderLeftWidth: index > 0 ? 1 : 0, borderLeftColor: C.line }}>
          <Txt variant="h2">{stat.value}</Txt>
          <Txt variant="label" color={C.muted} style={{ marginTop: 2 }}>{stat.label}</Txt>
        </View>
      ))}
    </View>
  );

  const authCard = (
    <View
      style={{
        backgroundColor: C.cream,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: C.line,
        padding: isDesktop ? 24 : 18,
        shadowColor: C.ink,
        shadowOpacity: 0.12,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: 10 },
        elevation: 6,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
        <Txt variant="monoSm" color={C.muted} style={{ textTransform: "uppercase", letterSpacing: 1 }}>Member account</Txt>
        <View accessibilityLabel={`Account service: ${status.label}`} style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: status.bg }}>
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: status.dot }} />
          <Txt variant="caption" color={status.fg} style={{ fontFamily: F.mono, fontSize: 10, lineHeight: 14, textTransform: "uppercase" }}>{status.label}</Txt>
        </View>
      </View>
      {mode === "login" ? (
        <Txt variant="bodyLarge" style={{ marginTop: 10, fontFamily: F.serif }}>Welcome back.</Txt>
      ) : (
        <Txt variant="bodyLarge" style={{ marginTop: 10, fontFamily: F.serif }}>Join the club.</Txt>
      )}
      <Txt variant="caption" color={C.muted} style={{ marginTop: 4 }}>
        {mode === "login"
          ? "Sign in and pick up exactly where your last lesson stopped."
          : "Create your member account and start your first path today."}
      </Txt>
      <View style={{ marginTop: 14 }}>
        <Segmented
          options={[{ value: "login", label: "Sign in" }, { value: "register", label: "Create account" }]}
          value={mode}
          onChange={(next) => { setMode(next); setError(""); setMessage(""); }}
          style={{ alignSelf: "stretch" }}
        />
      </View>

      <View style={{ gap: 13, marginTop: 16 }}>
        {mode === "register" ? (
          <>
            <Field label="Username" value={username} onChangeText={(v) => setUsername(v.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 30))} placeholder="e.g. Herman_M" autoCapitalize="none" autoCorrect={false} hint="Uppercase and lowercase letters are accepted; usernames are saved in lowercase." />
            <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
            <Field label="Admission number" value={admissionNumber} onChangeText={setAdmissionNumber} placeholder="e.g. 27+1138" autoCapitalize="none" autoCorrect={false} hint="Use the form YY+NNNN, for example 27+1138." />
            <View style={{ gap: 6 }}>
              <Txt variant="label" color={C.muted}>Form</Txt>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                {FORM_OPTIONS.map((option) => (
                  <Chip key={option} label={option} active={form === option} onPress={() => setForm(option)} />
                ))}
              </View>
            </View>
          </>
        ) : (
          <Field label="Username or email" value={identifier} onChangeText={setIdentifier} placeholder="Username or you@example.com" autoCapitalize="none" autoCorrect={false} />
        )}
        <Field label="Password" value={password} onChangeText={setPassword} placeholder={mode === "register" ? "8+ characters, upper/lowercase, symbol" : "Your password"} secureTextEntry autoCapitalize="none" autoCorrect={false} />

        {mode === "register" && password.length > 0 ? (
          <View accessibilityRole="progressbar" accessibilityLabel={`Password strength: ${passwordAssessment.label}`} accessibilityValue={{ min: 0, max: 4, now: passwordAssessment.score }} style={{ gap: 7 }}>
            <View style={{ flexDirection: "row", gap: 4 }}>
              {[1, 2, 3, 4].map((bar) => (
                <View key={bar} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: bar <= passwordAssessment.score ? (passwordAssessment.score <= 1 ? C.red : passwordAssessment.score === 2 ? C.amber : C.primary) : C.line }} />
              ))}
            </View>
            <Txt variant="caption" color={passwordAssessment.score <= 1 ? C.red : passwordAssessment.score === 2 ? C.muted : C.primary}>{passwordAssessment.label}. {passwordAssessment.hint}</Txt>
          </View>
        ) : null}

        {mode === "login" ? (
          <Pressable onPress={() => router.push("/forgot-password")} style={{ minHeight: 44, justifyContent: "center" }}>
            <Txt variant="caption" color={C.primary}>Forgot password?</Txt>
          </Pressable>
        ) : (
          <Txt variant="caption" color={C.muted}>Use at least 8 characters, including a lowercase letter, an uppercase letter, and a special symbol. Avoid common or reused passwords. We’ll email a verification link before your first sign-in.</Txt>
        )}

        {error ? (
          <View accessibilityLiveRegion="polite" style={{ backgroundColor: C.redSoft, borderRadius: 10, padding: 10 }}>
            <Txt variant="caption" color={C.red}>{error}</Txt>
          </View>
        ) : message ? (
          <View accessibilityLiveRegion="polite" style={{ backgroundColor: C.primarySoft, borderRadius: 10, padding: 10 }}>
            <Txt variant="caption" color={C.primary}>{message}</Txt>
          </View>
        ) : null}
        {verificationNeeded ? (
          <Button
            title="Resend verification email"
            onPress={async () => {
              setResending(true); setError("");
              try {
                const result = await Api.resendVerification(identifier.trim());
                setMessage(result.message || "If an account needs verification, a new link has been sent.");
              } catch (e) {
                const err = e instanceof Error ? e : new Error("We couldn't resend the verification email. Please try again.");
                setError(getUserMessage(err, "We couldn't resend the verification email. Please try again."));
              } finally { setResending(false); }
            }}
            loading={resending}
            variant="outline"
            small
          />
        ) : null}
        <Button title={mode === "login" ? "Sign in" : "Create account"} iconRight="arrow-right" onPress={submit} loading={busy} variant="primary" fullWidth />
      </View>
    </View>
  );

  return (
    <Screen responsive={responsive}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingTop: 12, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={{ width: "100%", maxWidth: 1120, alignSelf: "center" }}>
          {isDesktop ? (
            <View style={{ flexDirection: "row", gap: 48, alignItems: "center" }}>
              <View style={{ flex: 1.06, minWidth: 0 }}>
                {masthead}
                {manifesto}
                {pillars}
                {statBar}
              </View>
              <View style={{ flex: 0.94, minWidth: 0, maxWidth: 480 }}>
                {authCard}
              </View>
            </View>
          ) : (
            <>
              {masthead}
              {manifesto}
              <View style={{ marginTop: 24 }}>{authCard}</View>
              {pillars}
              {statBar}
            </>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 32 }}>
            <BrandMark size={18} />
            <Txt variant="monoSm" color={C.muted}>Code is a team sport.</Txt>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}
