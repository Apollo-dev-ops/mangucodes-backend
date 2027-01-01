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
  const cookies = trpc.support.legalDocuments.useQuery({ slug: "cookies" });
  const status = trpc.support.acceptanceStatus.useQuery(undefined, { enabled: Boolean(user) });
  const accept = trpc.support.accept.useMutation({ onSuccess: () => status.refetch() });
  const acceptedSlugs = new Set((status.data ?? []).filter((item) => item.accepted).map((item) => item.slug));
  const allAccepted = Boolean(status.data?.length) && status.data!.every((item) => item.accepted);

  const isLoading = terms.isLoading || privacy.isLoading || cookies.isLoading;
  const isError = terms.isError || privacy.isError || cookies.isError;

  const documents = [terms.data, privacy.data, cookies.data];

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 36 }}>
        <Txt variant="label" color={C.primary}>LEGAL</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>The fine print.</Txt>
        <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>Plain-language policies for using ManguCodes.</Txt>
        {isLoading ? <LoadingView label="Loading policies" /> : isError ? <ErrorView message="Legal documents are not available yet. Please try again later." onRetry={() => { void terms.refetch(); void privacy.refetch(); void cookies.refetch(); }} /> : (
          <>
            {documents.map((document, index) => document ? (
              <Card key={document.id} style={{ marginTop: 16 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
                  <Feather name="file-text" size={17} color={C.primary} />
                  <View style={{ flex: 1 }}><Txt variant="heading">{document.title}</Txt><Txt variant="monoSm" color={C.faint}>VERSION {document.version}</Txt></View>
                </View>
                <Txt variant="body" color={C.inkSoft} style={{ marginTop: 14, lineHeight: 22 }}>{document.body}</Txt>
                {user ? (
                  <Button title={acceptedSlugs.has(document.slug) ? `${document.title} accepted` : `I accept this ${document.slug === "terms" ? "Terms" : document.slug === "privacy" ? "Privacy Policy" : "Cookie Policy"}`} variant={acceptedSlugs.has(document.slug) ? "outline" : "primary"} disabled={acceptedSlugs.has(document.slug)} loading={accept.isPending} onPress={() => void accept.mutateAsync({ documentId: document.id })} style={{ marginTop: 16 }} />
                ) : null}
              </Card>
            ) : <Card key={`missing-policy-${index}`} style={{ marginTop: 16 }}><Txt variant="bodyBold">This policy is being prepared.</Txt><Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>The team will publish it before launch.</Txt></Card>)}
            {user && !allAccepted && status.data ? (
              <Card style={{ marginTop: 16, backgroundColor: C.cream }}>
                <Txt variant="bodyBold">Accept all legal agreements</Txt>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>You must accept every policy before using the app.</Txt>
                <Button title="Accept all agreements" variant="primary" loading={accept.isPending} onPress={async () => { for (const doc of status.data!.filter((d) => !d.accepted)) { await accept.mutateAsync({ documentId: doc.id }); } }} style={{ marginTop: 10, alignSelf: "flex-start" }} />
              </Card>
            ) : null}
            {!user ? <Card style={{ marginTop: 16, backgroundColor: C.cream }}><Txt variant="bodyBold">Sign in to record your Terms acceptance.</Txt><Button title="Sign in" variant="outline" onPress={() => router.push("/welcome")} style={{ marginTop: 10, alignSelf: "flex-start" }} /></Card> : null}
            {user ? (
              <Card style={{ marginTop: 16 }}>
                <Txt variant="bodyBold">Your data</Txt>
                <Txt variant="caption" color={C.muted} style={{ marginTop: 5 }}>Export or delete your data from Settings.</Txt>
                <Button title="Open data settings" variant="outline" onPress={() => router.push("/settings")} style={{ marginTop: 10, alignSelf: "flex-start" }} />
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
