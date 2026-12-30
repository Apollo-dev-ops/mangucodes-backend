import { Stack, useRouter } from "expo-router";

import { BackBar, EmptyState, Screen } from "@/components/kit";
import { useResponsive } from "@/hooks/use-responsive";

export default function NotFoundScreen() {
  const responsive = useResponsive();
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ title: "Not found" }} />
      <Screen responsive={responsive}>
        <BackBar />
        <EmptyState
          icon="compass"
          title="Page not found"
          body="The page you are looking for does not exist or has moved."
          action="Go home"
          onAction={() => router.replace("/")}
          level={1}
        />
      </Screen>
    </>
  );
}
