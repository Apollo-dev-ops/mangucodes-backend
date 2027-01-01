import { useResponsive } from "@/hooks/use-responsive";
import { getUserMessage } from "@/lib/userError";
import { useDesignColors } from "@/hooks/use-design-colors";
import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { BackBar, Button, Field, Screen, Txt } from "@/components/kit";
import { RADIUS } from "@/constants/design";
import * as Api from "@/lib/_core/api";

export default function ForgotPassword() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError(""); setMessage("");
    try { const result = await Api.requestPasswordReset(identifier.trim()); setMessage(result.message); }
    catch (e) { setError(getUserMessage(e, "Could not request a reset.")); }
    finally { setBusy(false); }
  };
  return <Screen responsive={responsive}><BackBar onBack={() => router.back()} /><ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled"><Txt variant="label" color={C.primary}>ACCOUNT RECOVERY</Txt><Txt variant="display" style={{ marginTop: 8 }}>Reset password.</Txt><Txt variant="body" color={C.muted} style={{ marginTop: 10 }}>Enter your username or account email. If it matches an account, Firebase will send a password-reset link.</Txt><View style={{ gap: 14, marginTop: 24 }}><Field label="Username or email" value={identifier} onChangeText={setIdentifier} placeholder="Username or you@example.com" autoCapitalize="none" autoCorrect={false} />{message ? <View style={{ backgroundColor: C.accentSurface, borderRadius: RADIUS.md, padding: 12 }}><Txt variant="caption">{message}</Txt></View> : null}{error ? <Txt variant="caption" color={C.red}>{error}</Txt> : null}<Button title="Send reset email" onPress={submit} loading={busy} icon="mail" /></View></ScrollView></Screen>;
}
