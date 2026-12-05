import { useLocalSearchParams } from 'expo-router';
import { Users } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { EmptyState, ErrorState, Screen, Section, Skeleton, Stack, Text, space } from '@/design';
import { PeriodStepper } from '@/features/parent/attendance-calendar';
import { useChildQuery } from '@/features/parent/child-query';
import { PlanLine, PlanWeekStrip } from '@/features/parent/plan-card';
import { addDays, dayTitle, duration, kstToday, rangeTitle } from '@/features/parent/today-format';
import { mondayOf, progressOf, visible } from '@/features/student-planner/planner';
import { parentApi } from '@/lib/api/parent-today';
import type { DailyPlan, PlansRangeResponse } from '@/lib/api/student-plan';
import { ChildSwitcher, useParentChild } from '@/lib/parent-child';
import { useResponsive } from '@/lib/responsive';

/**
 * 학생이 계획을 쓸 수 있는 가장 먼 날(오늘부터) — 서버 PLAN_EDIT_FUTURE_DAYS (src/lib/student-schedule-core.ts).
 * 조회 자체는 서버가 날짜를 막지 않지만(한 번에 42일까지), 그 뒤 주는 비어 있어서 넘기지 않는다. 지난 주는 끝없이 볼 수 있다.
 */
const FUTURE_DAYS = 28;

/** 주소로 받은 날짜(?date=) — 날짜가 아니면 null */
function parseDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

/**
 * 학부모 — 자녀 공부 계획 전체 보기(읽기 전용). 주를 넘기며 요일을 고르면 그날 계획이 아래에 나온다.
 * 홈 공부 계획 카드의 "전체 보기"·요일(?date=YYYY-MM-DD)과 전체 탭에서 들어온다.
 */
export default function ParentPlannerScreen() {
  const { selected } = useParentChild();
  const { isTablet } = useResponsive();
  const childId = selected?.id ?? null;
  const params = useLocalSearchParams<{ date?: string }>();

  const lastDay = addDays(kstToday(), FUTURE_DAYS);
  const [date, setDate] = useState(() => {
    const asked = parseDate(params.date);
    return asked && mondayOf(asked) <= lastDay ? asked : kstToday();
  });
  const weekStart = mondayOf(date);
  const weekEnd = addDays(weekStart, 6);

  const q = useChildQuery<PlansRangeResponse>(
    childId ? parentApi.plans(childId, weekStart, weekEnd) : null,
    childId,
  );
  // 주를 넘기는 동안 q.data 는 앞 주 것(isStale) — 그동안 요일 줄은 빈 칸, 목록은 불러오는 중으로 둔다
  const week = q.isStale ? null : q.data;
  const today = q.data?.today ?? kstToday();
  const days: DailyPlan[] =
    week?.days ?? Array.from({ length: 7 }, (_, i) => ({ date: addDays(weekStart, i), items: [] }));
  const items = visible(days.find((d) => d.date === date)?.items ?? []);
  const prog = progressOf(items);

  if (!selected) {
    return (
      <Screen kind="push" title="공부 계획" backFallback="/(parent)/(tabs)">
        <EmptyState icon={Users} title="연결된 자녀가 없어요" description="자녀를 연결하면 공부 계획을 볼 수 있어요." />
      </Screen>
    );
  }

  const canNext = addDays(weekStart, 7) <= lastDay;
  const range = rangeTitle(weekStart, weekEnd);

  return (
    <Screen
      kind="push"
      title="공부 계획"
      backFallback="/(parent)/(tabs)"
      right={<ChildSwitcher />}
      maxWidth={isTablet ? 640 : undefined}
      refreshing={q.isRefreshing}
      onRefresh={() => void q.refresh()}>
      <Stack>
        <Section>
          <View style={{ gap: space.x4 }}>
            <PeriodStepper
              label={weekStart <= today && today <= weekEnd ? `이번 주 · ${range}` : range}
              onPrev={() => setDate(addDays(date, -7))}
              onNext={() => setDate(addDays(date, 7))}
              canNext={canNext}
              prevLabel="이전 주"
              nextLabel="다음 주"
            />
            <PlanWeekStrip days={days} today={today} selected={date} onPressDay={setDate} />
          </View>
        </Section>

        <Section
          title={date === today ? `오늘 · ${dayTitle(date)}` : dayTitle(date)}
          description={
            week && prog.total > 0
              ? `${prog.total}개 중 ${prog.done}개 완료${prog.minutes ? ` · 목표 ${duration(prog.minutes)}` : ''}`
              : undefined
          }>
          {!week ? (
            q.error ? (
              <ErrorState message={q.error} onRetry={q.retry} />
            ) : (
              <View style={{ gap: space.x3 }}>
                <Skeleton style={{ height: 20, width: '80%' }} />
                <Skeleton style={{ height: 20, width: '60%' }} />
                <Skeleton style={{ height: 20, width: '70%' }} />
              </View>
            )
          ) : items.length === 0 ? (
            <Text variant="t4-regular" color="neutralSubtle">
              {date < today ? '이날은 계획을 쓰지 않았어요.' : '아직 계획을 쓰지 않았어요.'}
            </Text>
          ) : (
            <View style={{ gap: space.x3 }}>
              {items.map((it, i) => (
                <PlanLine key={it.id || `i${i}`} item={it} full />
              ))}
            </View>
          )}
        </Section>
      </Stack>
    </Screen>
  );
}
