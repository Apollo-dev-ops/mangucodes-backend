import { useDesignColors } from "@/hooks/use-design-colors";
import { Redirect } from "expo-router";
import React from "react";
import { ActivityIndicator, View } from "react-native";

import { BrandMark } from "@/components/brand-mark";
import { ErrorView, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

export default function Index() {
  const C = useDesignColors();
  const { user, loading, error, refresh } = useAuth();
  const profileQuery = trpc.profile.me.useQuery(undefined, {
    enabled: !loading && Boolean(user),
    retry: false,
  });

  if (loading || (user && profileQuery.isLoading)) {
    return (
      <View style={{ flex: 1, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", gap: 18 }}>
        <BrandMark size={74} />
        <Txt variant="label" color={C.muted}>ManguCodes</Txt>
        <ActivityIndicator color={C.primary} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={{ flex: 1, backgroundColor: C.paper, alignItems: "center", justifyContent: "center" }}>
        <ErrorView message="We couldn't verify your session. Check your connection and try again." onRetry={() => void refresh()} />
      </View>
    );
  }
  if (!user) return <Redirect href="/welcome" />;
  if (profileQuery.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: C.paper, alignItems: "center", justifyContent: "center" }}>
        <ErrorView message="We couldn't load your account profile." onRetry={() => void profileQuery.refetch()} />
      </View>
    );
  }
  if (!profileQuery.data?.profile?.onboarded) return <Redirect href="/onboarding" />;
  return <Redirect href="/(tabs)" />;
}
