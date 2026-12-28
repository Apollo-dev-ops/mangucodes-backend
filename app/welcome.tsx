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
import { assessPassword, isValidUsername, normalizeUsername, passwordPolicyMessage } from "@/shared/password-policy";
import { FORM_OPTIONS } from "@/shared/registration";
import { admissionNumberError, normalizeAdmissionNumber } from "@/shared/admission-number";

const POINTS: { icon: keyof typeof Feather.glyphMap; title: string; body: string }[] = [
  { icon: "book-open", title: "Learn from the club", body: "Six-lesson paths written by ManguCodes mentors, from your first print() to algorithms." },
  { icon: "code", title: "Practice with a real judge", body: "Write Python, JavaScript, C++ and more. Hidden tests check your work in seconds." },
  { icon: "users", title: "Build with your people", body: "Contests, hack nights, project showcases and a community that ships together." },
];

export default function Welcome() {
  const C = useDesignColors();
  const responsive = useResponsive();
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

  return <Screen responsive={responsive}><ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><BrandMark size={34} /><Txt variant="label" style={{ letterSpacing: 2 }}>MANGUCODES</Txt></View><Txt variant="monoSm" color={C.faint}>EST. 2024</Txt></View>
    <View style={{ marginTop: 32 }}><Txt variant="label" color={C.cobalt} style={{ marginBottom: 10 }}>MANG&apos;U HIGH SCHOOL · KENYA</Txt><Txt variant="display">Learn code.</Txt><Txt variant="display">Build <Txt variant="display" style={{ fontFamily: F.italic, color: C.cobalt }}>things.</Txt></Txt><Txt variant="display">Together.</Txt><Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 12, maxWidth: 520 }}>The official app of the ManguCodes coding club. Built by members, for members.</Txt></View>
    <View style={{ marginTop: 22, gap: 12 }}>{POINTS.map((point) => <View key={point.title} style={{ flexDirection: "row", gap: 12 }}><Feather name={point.icon} size={17} color={C.cobalt} /><View style={{ flex: 1 }}><Txt variant="bodyBold">{point.title}</Txt><Txt variant="caption" color={C.muted}>{point.body}</Txt></View></View>)}</View>
    <View style={{ marginTop: 24, backgroundColor: C.cream, borderRadius: 14, padding: 18, borderWidth: 1, borderColor: C.line }}><Txt variant="label" color={C.cobalt}>MEMBER ACCOUNT</Txt><View style={{ marginTop: 14 }}><Segmented options={[{ value: "login", label: "Sign in" }, { value: "register", label: "Create account" }]} value={mode} onChange={(next) => { setMode(next); setError(""); setMessage(""); }} /></View>
      <View style={{ gap: 13, marginTop: 16 }}>{mode === "register" ? <><Field label="Username" value={username} onChangeText={(v) => setUsername(v.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 30))} placeholder="e.g. Herman_M" autoCapitalize="none" autoCorrect={false} hint="Uppercase and lowercase letters are accepted; usernames are saved in lowercase." /><Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
<Field label="Admission number" value={admissionNumber} onChangeText={setAdmissionNumber} placeholder="e.g. 27+1138" autoCapitalize="none" autoCorrect={false} hint="Use the form YY+NNNN, for example 27+1138." />
<View style={{ gap: 6 }}><Txt variant="label" color={C.muted}>Form</Txt><View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>{FORM_OPTIONS.map((option) => <Chip key={option} label={option} active={form === option} onPress={() => setForm(option)} />)}</View></View></> : <Field label="Username or email" value={identifier} onChangeText={setIdentifier} placeholder="Username or you@example.com" autoCapitalize="none" autoCorrect={false} />}<Field label="Password" value={password} onChangeText={setPassword} placeholder={mode === "register" ? "8+ characters, upper/lowercase, symbol" : "Your password"} secureTextEntry autoCapitalize="none" autoCorrect={false} />
        {mode === "register" && password.length > 0 ? <View accessibilityRole="progressbar" accessibilityLabel={`Password strength: ${passwordAssessment.label}`} accessibilityValue={{ min: 0, max: 4, now: passwordAssessment.score }} style={{ gap: 7 }}><View style={{ flexDirection: "row", gap: 4 }}>{[1, 2, 3, 4].map((bar) => <View key={bar} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: bar <= passwordAssessment.score ? (passwordAssessment.score <= 1 ? C.red : passwordAssessment.score === 2 ? C.cobalt : C.lime) : C.inkSoft }} />)}</View><Txt variant="caption" color={passwordAssessment.score <= 1 ? C.red : passwordAssessment.score === 2 ? C.muted : C.lime}>{passwordAssessment.label}. {passwordAssessment.hint}</Txt></View> : null}
        {mode === "login" ? <Pressable onPress={() => router.push("/forgot-password")} style={{ minHeight: 44, justifyContent: "center" }}><Txt variant="caption" color={C.cobalt}>Forgot password?</Txt></Pressable> : <Txt variant="caption" color={C.muted}>Use at least 8 characters, including a lowercase letter, an uppercase letter, and a special symbol. Avoid common or reused passwords. We’ll email a verification link before your first sign-in.</Txt>}
        {message ? <Txt variant="caption" color={C.green}>{message}</Txt> : null}{error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}  {verificationNeeded ? <Button title="Resend verification email" onPress={async () => {
            setResending(true); setError("");
            try {
              const result = await Api.resendVerification(identifier.trim());
              setMessage(result.message || "If an account needs verification, a new link has been sent.");
            } catch (e) {
              const err = e instanceof Error ? e : new Error("We couldn't resend the verification email. Please try again.");
              setError(getUserMessage(err, "We couldn't resend the verification email. Please try again."));
            } finally { setResending(false); }
          }} loading={resending} variant="outline" small /> : null}<Button title={mode === "login" ? "Sign in" : "Create account"} icon="arrow-right" onPress={submit} loading={busy} variant="lime" />
      </View>
    </View>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 24 }}><BrandMark size={18} /><Txt variant="monoSm" color={C.faint}>Code is a team sport.</Txt></View>
  </ScrollView></Screen>;
}
