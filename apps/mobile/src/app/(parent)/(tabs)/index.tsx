import type { Href } from 'expo-router';
import {
  Bell,
  CalendarCheck,
  CalendarClock,
  ClipboardCheck,
  FileText,
  GraduationCap,
  Megaphone,
  MessageCircle,
  Receipt,
  TrendingUp,
  UserPlus,
  Users,
  UtensilsCrossed,
} from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import {
  Button,
  DashboardHeader,
  DashboardSkeleton,
  DashCol,
  DashGrid,
  DASHBOARD_MAX_WIDTH,
  EmptyState,
  ErrorState,
  HeaderIconButton,
  IconTile,
  ListRow,
  Screen,
  Section,
  ShortcutGrid,
  Skeleton,
  Stack,
  color,
  radius,
  space,
} from '@/design';
import { useChildQuery } from '@/features/parent/child-query';
import { ParentKpis } from '@/features/parent/home-kpis';
import { ChildPlanCard } from '@/features/parent/plan-card';
import {
  LatestReportCard,
  MonthPointsCard,
  NoticeCard,
  TodayTimelineCard,
  WeekStudyCard,
} from '@/features/parent/today-cards';
import { kstToday } from '@/features/parent/today-format';
import { heroCopy, TodayHero } from '@/features/parent/today-hero';
import { TuitionHomeBanner } from '@/features/tuition/home-banner';
import {
  parentApi,
  type ParentStudyStatsResponse,
  type ParentTodayResponse,
} from '@/lib/api/parent-today';
import { useParentBadges } from '@/lib/badges';
import { useMobileQuery, type ParentOverviewResponse } from '@/lib/mobile-api';
import { ChildSwitcher, useParentChild } from '@/lib/parent-child';
import { useResponsive } from '@/lib/responsive';

// typed routes 생성 전에도 컴파일되도록 Href 로 고정
const TUITION_ROUTE = '/(parent)/tuition' as Href;
const GUIDANCE_ROUTE = '/(parent)/guidance' as Href;

/**
 * 학부모 홈(오늘) — (수강료 알림) · 지금 상태 · 바로가기 · 지도 요청 · 오늘 타임라인 · 이번 주 공부 시간 · 상벌점 · 리포트 · 공지
 * 태블릿: 큰 머리말(지금 상태) → 숫자 타일(입실·공부 시간·상벌점) → 두 칸(이번 주 그래프 / 오늘 하루·리포트·공지)
 */
export default function ParentHomeScreen() {
  const { selected } = useParentChild();
  const { isTablet, isWide } = useResponsive();
  const childId = selected?.id ?? null;

  const today = useChildQuery<ParentTodayResponse>(
    childId ? parentApi.today(childId) : null,
    childId,
    { pollMs: 60_000 },
  );
  const week = useChildQuery<ParentStudyStatsResponse>(
    childId ? parentApi.studyStats(childId, 'week') : null,
    childId,
  );
  const overview = useMobileQuery<ParentOverviewResponse>('/api/mobile/v1/parent/overview');
  const badges = useParentBadges();

  const right = (
    <>
      <ChildSwitcher />
      <HeaderIconButton icon={Bell} href="/notifications" label="알림 설정" />
    </>
  );

  if (!selected) {
    return (
      <Screen kind="home" right={right}>
        <EmptyState
          icon={Users}
          title="연결된 자녀가 없어요"
          description="독서실에서 받은 학부모 초대 코드로 자녀를 연결해 주세요."
          action={
            <Button icon={UserPlus} href="/(parent)/link-child" size="md">
              자녀 연결하기
            </Button>
          }
        />
      </Screen>
    );
  }

  const onRefresh = () => {
    void Promise.all([today.refresh(), week.refresh(), overview.refresh()]);
  };
  const t = today.data;
  const overviewChild = overview.data?.children.find((c) => c.id === childId) ?? null;
  const month = Number((t?.date ?? kstToday()).slice(5, 7));

  let body;
  if (!t) {
    body = today.error ? (
      <ErrorState message={today.error} onRetry={today.retry} />
    ) : isTablet ? (
      <DashboardSkeleton columns={2} />
    ) : (
      <HomeSkeleton />
    );
  } else {
    // 바로가기 — 학생·직원 홈과 같은 그리드 (새 리포트·승인 대기 스케줄·결제할 수강료는 점).
    // 9개라서 3칸×3줄로 맞춘다 (4칸이면 마지막 줄에 하나만 남는다). 태블릿은 세로일 때만 반 칸에 보인다.
    const shortcuts = (
      <Section title="바로가기">
        <ShortcutGrid
          columns={3}
          items={[
            { key: 'attendance', label: '출결', icon: CalendarCheck, tone: 'ok', href: '/(parent)/attendance' },
            { key: 'reports', label: '리포트', icon: FileText, tone: 'brand', href: '/(parent)/(tabs)/reports', dot: badges.reports > 0 },
            { key: 'growth', label: '성적·생활', icon: TrendingUp, tone: 'info', href: '/(parent)/(tabs)/growth' },
            { key: 'lunch', label: '도시락', icon: UtensilsCrossed, tone: 'warn', href: '/(parent)/lunch' },
            { key: 'schedule', label: '등원 스케줄', icon: CalendarClock, tone: 'violet', href: '/(parent)/schedule', dot: badges.menu > 0 },
            { key: 'exams', label: '모의고사', icon: GraduationCap, tone: 'info', href: '/(parent)/exams' },
            { key: 'tuition', label: '수강료', icon: Receipt, tone: 'ok', href: TUITION_ROUTE, dot: overviewChild?.tuition != null },
            { key: 'inquiries', label: '원장님 문의', icon: MessageCircle, tone: 'brand', href: '/(parent)/inquiries' },
            { key: 'notices', label: '공지', icon: Megaphone, tone: 'gray', href: '/(parent)/notices' },
          ]}
        />
      </Section>
    );
    // 지도 요청 — 바로가기는 9칸(3×3)을 지키려고 타일을 늘리지 않고, 바로 아래 한 줄 카드로 둔다
    const guidance = (
      <Section flush>
        <ListRow
          href={GUIDANCE_ROUTE}
          leading={<IconTile icon={ClipboardCheck} tone="ok" />}
          title="지도 요청"
          description="선생님께 자녀 지도를 부탁해요"
        />
      </Section>
    );
    const latestReport = (
      <LatestReportCard
        latestReportAt={overview.data ? (overviewChild?.latestAnyReportAt ?? overviewChild?.latestReportAt ?? null) : undefined}
        now={t.now}
      />
    );
    if (isTablet) {
      // 지금 상태·상벌점은 머리말과 숫자 타일로 올라간다. 바로가기·지도 요청은 사이드바에 있어 가로에서는 뺀다(세로 레일엔 없음)
      const copy = heroCopy(t);
      const childInfo = [t.child.name, t.child.grade, t.child.seat ? `${t.child.seat}번` : null].filter(Boolean).join(' · ');
      body = (
        <View>
          <DashboardHeader eyebrow={childInfo} title={copy.title} subtitle={copy.lines.join(' · ') || undefined} />
          <Stack>
            <ParentKpis today={t} week={week.data} month={month} points={overviewChild?.monthPoints ?? null} />
            <DashGrid>
              <DashCol flex={1.35}>
                <WeekStudyCard stats={week.data} loading={week.isLoading} />
                <ChildPlanCard studentId={t.child.id} />
                {!isWide && shortcuts}
                {!isWide && guidance}
              </DashCol>
              <DashCol>
                <TodayTimelineCard today={t} />
                {latestReport}
                {t.notice && <NoticeCard notice={t.notice} />}
              </DashCol>
            </DashGrid>
          </Stack>
        </View>
      );
    } else {
      body = (
        <Stack>
          <TodayHero today={t} />
          {shortcuts}
          {guidance}
          <TodayTimelineCard today={t} />
          <WeekStudyCard stats={week.data} loading={week.isLoading} />
          <ChildPlanCard studentId={t.child.id} />
          <MonthPointsCard month={month} points={overviewChild?.monthPoints ?? null} />
          {latestReport}
          {t.notice && <NoticeCard notice={t.notice} />}
        </Stack>
      );
    }
  }

  return (
    <Screen
      kind="home"
      right={right}
      maxWidth={isTablet ? DASHBOARD_MAX_WIDTH : undefined}
      refreshing={today.isRefreshing || week.isRefreshing || overview.isRefreshing}
      onRefresh={onRefresh}>
      {/* 수강료 알림은 폰에서는 오늘 카드 위, 태블릿에서는 대시보드 위에 한 줄로 */}
      <Stack>
        <TuitionHomeBanner banner={overviewChild?.tuition} />
        {body}
      </Stack>
    </Screen>
  );
}

function HomeSkeleton() {
  return (
    <Stack>
      <View style={s.skelCard}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.x3 }}>
          <Skeleton style={{ width: 44, height: 44, borderRadius: 22 }} />
          <View style={{ gap: space.x1_5 }}>
            <Skeleton style={{ width: 88, height: 18 }} />
            <Skeleton style={{ width: 120, height: 14 }} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: space.x4 }}>
          <Skeleton style={{ width: 56, height: 56, borderRadius: 28 }} />
          <View style={{ flex: 1, gap: space.x2 }}>
            <Skeleton style={{ width: '85%', height: 26 }} />
            <Skeleton style={{ width: '60%', height: 18 }} />
          </View>
        </View>
        <Skeleton style={{ height: 76, borderRadius: radius.r4 }} />
      </View>
      <View style={s.skelCard}>
        <Skeleton style={{ width: 96, height: 22 }} />
        {[0, 1, 2].map((i) => (
          <View key={i} style={{ flexDirection: 'row', gap: space.x3, alignItems: 'center' }}>
            <Skeleton style={{ width: 44, height: 18 }} />
            <Skeleton style={{ width: 14, height: 14, borderRadius: 7 }} />
            <Skeleton style={{ flex: 1, height: 18 }} />
          </View>
        ))}
      </View>
      <View style={s.skelCard}>
        <Skeleton style={{ width: 140, height: 22 }} />
        <Skeleton style={{ height: 96, borderRadius: radius.r3 }} />
      </View>
    </Stack>
  );
}

const s = StyleSheet.create({
  skelCard: {
    backgroundColor: color.bg.layerDefault,
    borderRadius: radius.r5,
    padding: space.x5,
    gap: space.x4,
  },
});
