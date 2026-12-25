import { useResponsive } from "@/hooks/use-responsive";
import { useDesignColors } from "@/hooks/use-design-colors";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Button, Field, Screen, Segmented, Txt } from "@/components/kit";
import { BrandMark } from "@/components/brand-mark";
import { F } from "@/constants/design";
import { useAuth } from "@/hooks/use-auth";
import * as Api from "@/lib/_core/api";
import Constants from "expo-constants";
import * as Google from "expo-auth-session/providers/google";
import * as WebBrowser from "expo-web-browser";
import { assessPassword, isValidUsername, normalizeUsername, passwordPolicyMessage } from "@/shared/password-policy";
import { FORM_OPTIONS } from "@/shared/registration";
import { admissionNumberError, normalizeAdmissionNumber } from "@/shared/admission-number";

WebBrowser.maybeCompleteAuthSession();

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
  const [totpCode, setTotpCode] = useState("");
  const [totpNeeded, setTotpNeeded] = useState(false);
  const passwordAssessment = assessPassword(password);
  const extra = (Constants.expoConfig?.extra ?? {}) as Record<string, string | undefined>;
  const googleWebClientId = extra.googleWebClientId || "";
  const googleAndroidClientId = extra.googleAndroidClientId || "";
  const googleIosClientId = extra.googleIosClientId || "";
  const googleConfigured = Boolean(googleWebClientId || googleAndroidClientId || googleIosClientId);

  React.useEffect(() => { if (user) router.replace("/"); }, [user, router]);

  const submit = async () => {
    setBusy(true); setError(""); setMessage(""); setVerificationNeeded(false);
    try {
      if (mode === "register") {
        const cleanUsername = normalizeUsername(username);
        if (!isValidUsername(cleanUsername)) throw new Error("Username must be 3–30 letters, numbers or underscores.");
        const passwordError = passwordPolicyMessage(password);
        if (passwordError) throw new Error(passwordError);
        const cleanAdmissionNumber = normalizeAdmissionNumber(admissionNumber);
        const admissionError = admissionNumberError(cleanAdmissionNumber);
        if (admissionError) throw new Error(admissionError);
        const result = await Api.registerAccount({ username: cleanUsername, email: email.trim(), password, admissionNumber: cleanAdmissionNumber, form });
        setMessage(result.message); setMode("login"); setIdentifier(cleanUsername); setPassword("");
      } else {
        await Api.loginAccount({ identifier: identifier.trim(), password, totpCode: totpNeeded ? totpCode.trim() : undefined });
        const sessionVerified = await refresh();
        if (!sessionVerified) {
          setError("Your sign-in was accepted, but we couldn't confirm your app session. Check your connection and try again; you don't need to reset your password again.");
          return;
        }
        router.replace("/");
      }
    } catch (e) {
      // Name the real cause: a wrong password, a refused origin, a rate limit or
      // no connection. api.ts builds the text when the server sends none.
      const err = e instanceof Error ? e : new Error(Api.describeHttpStatus(0));
      if (err instanceof Api.ApiError && err.code === "EMAIL_NOT_VERIFIED") { setMessage(err.message); setVerificationNeeded(true); }
      else if (err instanceof Api.ApiError && (err.code === "TOTP_REQUIRED" || err.code === "INVALID_TOTP")) { setTotpNeeded(true); setError(err.message || "Enter your authenticator code."); }
      else setError(err.message || "We couldn't sign you in. Check your details and try again.");
    } finally { setBusy(false); }
  };

  return <Screen responsive={responsive}><ScrollView contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 40 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 8 }}><View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><BrandMark size={34} /><Txt variant="label" style={{ letterSpacing: 2 }}>MANGUCODES</Txt></View><Txt variant="monoSm" color={C.faint}>EST. 2024</Txt></View>
    <View style={{ marginTop: 32 }}><Txt variant="label" color={C.cobalt} style={{ marginBottom: 10 }}>MANG&apos;U HIGH SCHOOL · KENYA</Txt><View role="heading" aria-level={1} accessibilityLabel="Learn code. Build things. Together."><Txt variant="display">Learn code.</Txt><Txt variant="display">Build <Txt variant="display" style={{ fontFamily: F.italic, color: C.cobalt }}>things.</Txt></Txt><Txt variant="display">Together.</Txt></View><Txt variant="bodyLarge" color={C.inkSoft} style={{ marginTop: 12, maxWidth: 520 }}>The official app of the ManguCodes coding club. Built by members, for members.</Txt></View>
    <View style={{ marginTop: 22, gap: 12 }}>{POINTS.map((point) => <View key={point.title} style={{ flexDirection: "row", gap: 12 }}><Feather name={point.icon} size={17} color={C.cobalt} /><View style={{ flex: 1 }}><Txt variant="bodyBold">{point.title}</Txt><Txt variant="caption" color={C.muted}>{point.body}</Txt></View></View>)}</View>
    <View style={{ marginTop: 24, backgroundColor: C.cream, borderRadius: 14, padding: 18, borderWidth: 1, borderColor: C.line }}><Txt variant="label" color={C.cobalt}>MEMBER ACCOUNT</Txt><View style={{ marginTop: 14 }}><Segmented options={[{ value: "login", label: "Sign in" }, { value: "register", label: "Create account" }]} value={mode} onChange={(next) => { setMode(next); setError(""); setMessage(""); }} /></View>
      <View style={{ gap: 13, marginTop: 16 }}>{mode === "register" ? <><Field label="Username" value={username} onChangeText={(v) => setUsername(v.replace(/[^a-zA-Z0-9_]/g, "").slice(0, 30))} placeholder="e.g. Herman_M" autoCapitalize="none" autoCorrect={false} hint="Uppercase and lowercase letters are accepted; usernames are saved in lowercase." /><Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} /><Field label="Admission number" value={admissionNumber} onChangeText={setAdmissionNumber} placeholder="27+1138" autoCapitalize="none" autoCorrect={false} hint="Use YY+NNNN, for example 27+1138." /><View style={{ gap: 6 }}><Txt variant="caption" color={C.muted}>Form</Txt><Segmented options={FORM_OPTIONS.map((option) => ({ value: option, label: option }))} value={form} onChange={setForm} /></View></> : <Field label="Username or email" value={identifier} onChangeText={setIdentifier} placeholder="Username or you@example.com" autoCapitalize="none" autoCorrect={false} />}<Field label="Password" value={password} onChangeText={setPassword} placeholder={mode === "register" ? "8+ characters, upper/lowercase, symbol" : "Your password"} secureTextEntry autoCapitalize="none" autoCorrect={false} />
        {mode === "login" && totpNeeded ? <Field label="Authenticator code" value={totpCode} onChangeText={setTotpCode} placeholder="123456" keyboardType="numeric" autoCapitalize="none" autoCorrect={false} /> : null}
        {mode === "register" && password.length > 0 ? <View accessibilityRole="progressbar" accessibilityLabel={`Password strength: ${passwordAssessment.label}`} accessibilityValue={{ min: 0, max: 4, now: passwordAssessment.score }} style={{ gap: 7 }}><View style={{ flexDirection: "row", gap: 4 }}>{[1, 2, 3, 4].map((bar) => <View key={bar} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: bar <= passwordAssessment.score ? (passwordAssessment.score <= 1 ? C.red : passwordAssessment.score === 2 ? C.cobalt : C.lime) : C.inkSoft }} />)}</View><Txt variant="caption" color={passwordAssessment.score <= 1 ? C.red : passwordAssessment.score === 2 ? C.muted : C.lime}>{passwordAssessment.label}. {passwordAssessment.hint}</Txt></View> : null}
        {mode === "login" ? <Pressable onPress={() => router.push("/forgot-password")} style={{ minHeight: 44, justifyContent: "center" }}><Txt variant="caption" color={C.cobalt}>Forgot password?</Txt></Pressable> : <Txt variant="caption" color={C.muted}>Use at least 8 characters, including a lowercase letter, an uppercase letter, and a special symbol. Avoid common or reused passwords. We’ll email a verification link before your first sign-in.</Txt>}
        {message ? <Txt variant="caption" color={C.green}>{message}</Txt> : null}{error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}        {verificationNeeded ? <Button title="Resend verification email" onPress={submit} loading={busy} variant="outline" small /> : null}<Button title={mode === "login" ? "Sign in" : "Create account"} icon="arrow-right" onPress={submit} loading={busy} variant="lime" />
        {googleConfigured ? (
          <GoogleSignInButton
            webClientId={googleWebClientId}
            androidClientId={googleAndroidClientId}
            iosClientId={googleIosClientId}
            busy={busy}
            setBusy={setBusy}
            setError={setError}
            refresh={refresh}
            router={router}
          />
        ) : null}
      </View>
    </View>
    <Button title="Browse as a guest" variant="outline" onPress={() => router.replace("/(tabs)")} style={{ marginTop: 12 }} /><Txt variant="caption" color={C.faint} center style={{ marginTop: 8 }}>Email/password accounts. Guests can explore learning paths, problems and the community.</Txt>
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 24 }}><BrandMark size={18} /><Txt variant="monoSm" color={C.faint}>Code is a team sport.</Txt></View>
  </ScrollView></Screen>;
}

type GoogleSignInButtonProps = {
  webClientId: string;
  androidClientId: string;
  iosClientId: string;
  busy: boolean;
  setBusy: (v: boolean) => void;
  setError: (v: string) => void;
  refresh: () => Promise<boolean>;
  router: ReturnType<typeof useRouter>;
};

function GoogleSignInButton(props: GoogleSignInButtonProps) {
  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: props.webClientId,
    androidClientId: props.androidClientId || undefined,
    iosClientId: props.iosClientId || undefined,
  });

  React.useEffect(() => {
    if (!response) return;
    if (response.type === "success") {
      const idToken = response.authentication?.idToken;
      if (!idToken) { props.setError("Google sign-in did not return an ID token."); return; }
      props.setBusy(true); props.setError("");
      (async () => {
        try {
          await Api.loginWithGoogle(idToken);
          const ok = await props.refresh();
          if (!ok) { props.setError("Your sign-in was accepted, but we couldn't confirm your app session."); return; }
          props.router.replace("/");
        } catch (e) {
          const err = e instanceof Error ? e : new Error("Google sign-in failed.");
          props.setError(err.message || "Google sign-in failed. Try again.");
        } finally { props.setBusy(false); }
      })();
    } else if (response.type === "error") {
      props.setError(response.error?.message || "Google sign-in failed. Try again.");
    }
  }, [response]);

  return (
    <Button
      title="Continue with Google"
      icon="globe"
      onPress={() => void promptAsync()}
      loading={props.busy}
      variant="outline"
      disabled={!request}
    />
  );
}
