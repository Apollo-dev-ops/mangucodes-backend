import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";

import { BackBar, Button, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import * as Api from "@/lib/_core/api";

export default function VerifyEmail() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const params = useLocalSearchParams<{ oobCode?: string }>();
  const { refresh } = useAuth();
  const [status, setStatus] = useState<"idle" | "verifying" | "success" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const code = typeof params.oobCode === "string" ? params.oobCode : "";
    if (!code) {
      setStatus("error");
      setMessage("Verification code is missing.");
      return;
    }
    let cancelled = false;
    setStatus("verifying");
    (async () => {
      try {
        await Api.verifyEmail(code);
        if (cancelled) return;
        await refresh();
        setStatus("success");
        setMessage("Your email is verified. You now have full access.");
      } catch (e) {
        if (cancelled) return;
        setStatus("error");
        setMessage(e instanceof Error ? e.message : "Verification failed.");
      }
    })();
    return () => { cancelled = true; };
  }, [params.oobCode, refresh]);

  return (
    <Screen responsive={responsive}>
      <BackBar onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: 24 }}>
        <Txt variant="label" color={C.cobalt}>EMAIL VERIFICATION</Txt>
        <Txt variant="display" level={1} style={{ marginTop: 8 }}>Verify email.</Txt>
        {status === "verifying" ? <Txt variant="body" color={C.muted} style={{ marginTop: 16 }}>Verifying…</Txt> : null}
        {status === "success" ? <Txt variant="body" color={C.green} style={{ marginTop: 16 }}>{message}</Txt> : null}
        {status === "error" ? <Txt variant="body" color={C.red} style={{ marginTop: 16 }}>{message}</Txt> : null}
        <View style={{ marginTop: 24 }}>
          <Button title="Continue" onPress={() => router.replace("/")} />
        </View>
      </ScrollView>
    </Screen>
  );
}