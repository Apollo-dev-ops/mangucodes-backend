import React from "react";
import { getUserMessage } from "@/lib/userError";
import { Pressable, ScrollView, View } from "react-native";

import { BackBar, Card, EmptyState, ErrorView, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { useDesignColors } from "@/hooks/use-design-colors";
import { useResponsive } from "@/hooks/use-responsive";
import { useToast } from "@/components/toast-provider";
import { trpc } from "@/lib/trpc";

export default function ApprovalQueueScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user } = useAuth();
  const gutter = responsive.horizontalGutter;

  const pending = trpc.rbac.governance.pendingApprovals.useQuery(undefined, { retry: false });
  const toast = useToast();
  const approve = trpc.rbac.assignments.approve.useMutation({ onSuccess: () => { pending.refetch(); toast.show("Approved", "success"); } });
  const reject = trpc.rbac.assignments.reject.useMutation({ onSuccess: () => { pending.refetch(); toast.show("Rejected", "success"); } });

  if (!user && typeof window === "undefined") { 
    return <Screen responsive={responsive}><BackBar /><View style={{ padding: 24 }}><Txt variant="heading">Access denied</Txt></View></Screen>;
  }

  return (
    <Screen responsive={responsive}>
      <BackBar />
      <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
        <Txt variant="label" color={C.cobalt}>GOVERNANCE</Txt>
        <Txt variant="display" style={{ marginTop: 4 }}>Approval queue.</Txt>
        {pending.isLoading ? <LoadingView label="Loading" /> : pending.isError ? <ErrorView message={getUserMessage(pending.error)} onRetry={() => pending.refetch()} /> : (
          <View style={{ gap: 8, marginTop: 12 }}>
            {(pending.data ?? []).length === 0 ? <EmptyState icon="check" title="No pending approvals." /> : null}
            {(pending.data ?? []).map((a: any) => (
              <Card key={a.id} style={{ padding: 12, gap: 6 }}>
                <Txt variant="bodyBold">Principal #{a.principalId} · role #{a.roleId}</Txt>
                <Txt variant="caption" color={C.muted}>{a.scopeType} {a.scopeId ?? ""}</Txt>
                <View style={{ flexDirection: "row", gap: 12 }}>
                  <Pressable onPress={() => approve.mutate({ assignmentId: a.id })}><Txt variant="caption" color={C.cobalt}>Approve</Txt></Pressable>
                  <Pressable onPress={() => reject.mutate({ assignmentId: a.id, reason: "Rejected" })}><Txt variant="caption" color={C.red}>Reject</Txt></Pressable>
                </View>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}