import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { Feather } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React from "react";
import { ScrollView, View } from "react-native";
import { BackBar, Button, Card, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

export default function LegalScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const router = useRouter();
  const { user } = useAuth();
  const terms = trpc.support.legalDocuments.useQuery({ slug: "terms" });
  const privacy = trpc.support.legalDocuments.useQuery({ slug: "privacy" });
  const status = trpc.support.acceptanceStatus.useQuery(undefined, { enabled: Boolean(user) });
  const accept = trpc.support.accept.useMutation({ onSuccess: () => status.refetch() });
  const currentTerms = terms.data;
  const termsAccepted = status.data?.find((item) => item.slug === "terms")?.accepted ?? false;

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>LEGAL</Txt>
        <Txt variant="display" level={1} style={{ marginTop: 4 }}>The fine print.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Plain-language policies for using ManguCodes.</Txt>
        {terms.isLoading || privacy.isLoading ? <LoadingView label="Loading policies" /> : terms.isError || privacy.isError ? <ErrorView message="Legal documents are not available yet. Please try again later." onRetry={() => { void terms.refetch(); void privacy.refetch(); }} /> : (
          <>
            {[currentTerms, privacy.data].map((document) => document ? (
              <Card key={document.id} style={{ marginTop: 16 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
                  <Feather name="file-text" size={17} color={C.cobalt} />
                  <View style={{ flex: 1 }}><Txt variant="heading">{document.title}</Txt><Txt variant="monoSm" color={C.faint}>VERSION {document.version}</Txt></View>
                </View>
                <Txt variant="body" color={C.inkSoft} style={{ marginTop: 14, lineHeight: 22 }}>{document.body}</Txt>
                {document.slug === "terms" && user ? (
                  <Button title={termsAccepted ? "Terms accepted" : "I accept the current Terms"} variant={termsAccepted ? "outline" : "lime"} disabled={termsAccepted} loading={accept.isPending} onPress={() => void accept.mutateAsync({ documentId: document.id })} style={{ marginTop: 16 }} />
                ) : null}
              </Card>
            ) : <Card key="missing-policy" style={{ marginTop: 16 }}><Txt variant="bodyBold">This policy is being prepared.</Txt><Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>The team will publish it before launch.</Txt></Card>)}
            {!user ? <Card style={{ marginTop: 16, backgroundColor: C.cream }}><Txt variant="bodyBold">Sign in to record your Terms acceptance.</Txt><Button title="Sign in" variant="outline" onPress={() => router.push("/welcome")} style={{ marginTop: 10, alignSelf: "flex-start" }} /></Card> : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
