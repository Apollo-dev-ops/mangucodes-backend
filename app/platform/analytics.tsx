import React from "react";
import { View } from "react-native";

import { Card, ErrorView, LoadingView, Txt } from "@/components/kit";
import { AdminGate, Notice, PlatformNav, PlatformPage, StatGrid } from "@/components/platform/bits";
import { useDesignColors } from "@/hooks/use-design-colors";
import { trpc } from "@/lib/trpc";

function DayBars({ title, data }: { title: string; data: { date: string; count: number }[] }) {
  const C = useDesignColors();
  const max = Math.max(1, ...data.map((item) => item.count));
  const total = data.reduce((sum, item) => sum + item.count, 0);
  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Txt variant="bodyBold">{title}</Txt>
        <Txt variant="caption" color={C.muted}>{total} in the last 14 days</Txt>
      </View>
      {data.map((item) => (
        <View key={item.date} style={{ flexDirection: "row", alignItems: "center", gap: 8 }} accessibilityLabel={`${item.date}: ${item.count}`}>
          <Txt variant="caption" color={C.muted} style={{ width: 82 }}>{item.date.slice(5)}</Txt>
          <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: C.subtle, overflow: "hidden" }}>
            <View style={{ width: `${Math.max(item.count > 0 ? 4 : 0, (item.count / max) * 100)}%`, height: 8, borderRadius: 4, backgroundColor: C.primary }} />
          </View>
          <Txt variant="caption" color={C.ink} style={{ width: 30, textAlign: "right" }}>{item.count}</Txt>
        </View>
      ))}
    </Card>
  );
}

export default function PlatformAnalyticsScreen() {
  const query = trpc.platform.analytics.overview.useQuery(undefined, { retry: false });

  return (
    <AdminGate>
      <PlatformPage
        eyebrow="INTELLIGENCE"
        title="Platform analytics."
        subtitle="Real counts from the database for people, learning, practice and community activity. No sample data."
      >
        <PlatformNav current="analytics" />
        <Notice>
          These numbers come from live tables. Days with no activity show zero. The time range is the last 14 days for
          the daily charts and 7 or 30 days for the totals.
        </Notice>

        {query.isLoading ? <LoadingView label="Reading analytics" /> : null}
        {query.isError ? <ErrorView message="Could not load platform analytics." onRetry={() => query.refetch()} /> : null}

        {query.data ? (
          <>
            <StatGrid
              items={[
                { label: "Total users", value: query.data.users.total },
                { label: "New in 7 days", value: query.data.users.new7 },
                { label: "Active in 7 days", value: query.data.users.active7, hint: "Signed in during 7 days" },
                { label: "Active in 30 days", value: query.data.users.active30 },
              ]}
            />
            <StatGrid
              items={[
                { label: "Lesson completions", value: query.data.learning.lessonCompletions, hint: `${query.data.learning.recentLessonCompletions} in 14 days` },
                { label: "Course enrolments", value: query.data.learning.courseEnrollments },
                { label: "Practice submissions", value: query.data.practice.submissions, hint: `${query.data.practice.reviewed} scored` },
                { label: "Average practice score", value: query.data.practice.avgScore },
              ]}
            />
            <StatGrid
              items={[
                { label: "Posts", value: query.data.community.posts },
                { label: "Messages", value: query.data.community.messages },
                { label: "New in 30 days", value: query.data.users.new30 },
              ]}
            />

            <DayBars title="New users per day" data={query.data.series.newUsers} />
            <DayBars title="Lesson completions per day" data={query.data.series.lessonCompletions} />
            <DayBars title="Practice submissions per day" data={query.data.series.submissions} />
          </>
        ) : null}
      </PlatformPage>
    </AdminGate>
  );
}
