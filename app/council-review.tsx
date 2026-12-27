import { useDesignColors } from "@/hooks/use-design-colors";
import { getUserMessage } from "@/lib/userError";
import { useResponsive } from "@/hooks/use-responsive";
import React, { useState } from "react";
import { ScrollView, View } from "react-native";
import { BackBar, Badge, Button, Card, Field, LoadingView, Screen, Txt } from "@/components/kit";
import { useAuth } from "@/hooks/use-auth";
import { trpc } from "@/lib/trpc";

/**
 * Admin council review.
 *
 * One question goes to several model seats, which answer in parallel. The
 * screen shows each seat's model, time and answer, so an admin can compare
 * them. A council answer is advice only; a human stays the approver.
 */
export default function CouncilReviewScreen() {
  const C = useDesignColors();
  const responsive = useResponsive();
  const { user, loading } = useAuth();
  const gutter = responsive.horizontalGutter;
  const [question, setQuestion] = useState("");
  const [context, setContext] = useState("");

  // The server owns the admin check: `council.status` refuses anyone else.
  const status = trpc.council.status.useQuery(undefined, { enabled: Boolean(user), retry: false });
  const review = trpc.council.review.useMutation();

  // Hold the sign-in gate until the session check settles, without dropping the heading.
  if (!user && loading) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24 }}>
          <Txt variant="display" level={1}>Council review.</Txt>
        </View>
        <LoadingView label="Checking your session" />
      </Screen>
    );
  }

  if (!user) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Txt variant="heading" level={1}>Sign in required</Txt>
        </View>
      </Screen>
    );
  }

  if (status.isError) {
    return (
      <Screen responsive={responsive}>
        <BackBar />
        <View style={{ padding: 24, alignItems: "center" }}>
          <Txt variant="heading">Admin access required</Txt>
          <Txt variant="body" color={C.muted} style={{ marginTop: 6, textAlign: "center" }}>
            Only an administrator can run a council review.
          </Txt>
        </View>
      </Screen>
    );
  }

  const canAsk = question.trim().length >= 3 && !review.isPending;
  const outcome = review.data;

  const body = (
    <ScrollView contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: 36 }}>
      <Txt variant="label" color={C.cobalt}>ADMIN</Txt>
      <Txt variant="display" level={1} style={{ marginTop: 4 }}>Council review.</Txt>
      <Txt variant="body" color={C.muted} style={{ marginTop: 6 }}>
        One question, several model seats, one answer each. The council gives advice. A person still approves.
      </Txt>

      {status.data ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          <Badge label={`${status.data.seats.length} seats`} tone="info" />
          <Badge label={`${status.data.defaultSeats} per review`} />
          <Badge label={status.data.nvidiaConfigured ? "NVIDIA ready" : "NVIDIA missing"} tone={status.data.nvidiaConfigured ? "success" : "danger"} />
          <Badge label={status.data.groqConfigured ? "Groq ready" : "Groq missing"} tone={status.data.groqConfigured ? "success" : "danger"} />
        </View>
      ) : null}

      <Card style={{ padding: 14, marginTop: 16, gap: 12 }}>
        <Field
          label="Question"
          value={question}
          onChangeText={setQuestion}
          placeholder="What should the council review?"
          multiline
          maxLength={4000}
          hint="At least 3 characters."
        />
        <Field
          label="Context (optional)"
          value={context}
          onChangeText={setContext}
          placeholder="Paste code, notes or the decision under review."
          multiline
          maxLength={20000}
          hint={`${context.length}/20000 characters.`}
        />
        <Button
          title="Run review"
          icon="users"
          fullWidth
          disabled={!canAsk}
          loading={review.isPending}
          onPress={() => review.mutate({ question: question.trim(), context: context.trim() || undefined })}
        />
        {review.isPending ? <Txt variant="caption" color={C.muted}>Seats are answering. This can take up to a minute.</Txt> : null}
        {review.isError ? <Txt variant="caption" color={C.error}>{getUserMessage(review.error)}</Txt> : null}
      </Card>

      {review.isPending ? <LoadingView label="Asking the seats" /> : null}

      {outcome ? (
        <View style={{ gap: 10, marginTop: 18 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Badge label={`${outcome.answered}/${outcome.requested} answered`} tone={outcome.complete ? "success" : outcome.ok ? "warning" : "danger"} />
            {outcome.fallbackUsed ? <Badge label="fallback used" tone="warning" /> : null}
          </View>

          {outcome.seats.map((seat) => (
            <Card key={seat.seat} style={{ padding: 12, gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <Badge label={`Seat ${seat.seat}`} tone={seat.ok ? "success" : "danger"} dot />
                <Txt variant="monoSm" color={C.faint}>{seat.provider}</Txt>
                <Txt variant="monoSm" color={C.ink}>{seat.answeredBy ?? seat.model}</Txt>
                <Txt variant="monoSm" color={C.faint}>{(seat.latencyMs / 1000).toFixed(1)}s</Txt>
                {seat.fallbackUsed ? <Badge label="fallback" tone="warning" /> : null}
              </View>
              {seat.answeredBy && seat.answeredBy !== seat.model ? (
                <Txt variant="caption" color={C.muted}>Asked {seat.model}. Answered by {seat.answeredBy}.</Txt>
              ) : null}
              {seat.ok ? (
                <Txt variant="body">{seat.content}</Txt>
              ) : (
                <Txt variant="caption" color={C.error}>
                  No answer ({seat.error ?? "unknown"}). A human still needs to review this.
                </Txt>
              )}
            </Card>
          ))}

          <Txt variant="caption" color={C.faint}>
            Council output is advice. A person stays the approver of record.
          </Txt>
        </View>
      ) : null}
    </ScrollView>
  );

  return (
    <Screen responsive={responsive}>
      <BackBar />
      {body}
    </Screen>
  );
}
