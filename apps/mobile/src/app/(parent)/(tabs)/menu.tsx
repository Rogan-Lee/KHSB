import { useRouter, type Href } from 'expo-router';
import {
  Bell,
  CalendarClock,
  CalendarOff,
  Car,
  Check,
  ClipboardCheck,
  GraduationCap,
  Headset,
  ListChecks,
  LogOut,
  Megaphone,
  MessageSquareText,
  Moon,
  Receipt,
  ShieldCheck,
  UserPlus,
  Utensils,
  type LucideIcon,
} from 'lucide-react-native';
import { Fragment, type ReactNode, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Avatar,
  Badge,
  color,
  confirm,
  DashCol,
  DashGrid,
  Divider,
  IconTile,
  ListRow,
  Screen,
  Section,
  space,
  Stack,
  TABLET_WIDE,
  Text,
  toast,
  useResponsive,
  type Tone,
} from '@/design';
import { useChildQuery } from '@/features/parent/child-query';
import {
  parentServicePaths,
  type ParentLunchSummary,
  type ParentServicesSummary,
} from '@/lib/api/parent-services';
import type { ParentTuitionSummary } from '@/lib/api/parent-tuition';
import { refreshBadges } from '@/lib/badges';
import { childMeta, useParentChild } from '@/lib/parent-child';
import { useSession } from '@/lib/session';
import { SUPPORT_URL, openHelpPage } from '@/lib/support';

// 학부모 전체 탭 — 프로필(연결된 자녀) → 신청(수강료 포함) · 소통 → 앱 설정 → 로그아웃.
// 학생 앱 전체 탭과 같은 문법(흰 카드 + ListRow + IconTile).

// 다른 에이전트가 만드는 화면 — typed routes 생성 전에도 컴파일되도록 Href 로 고정
const ROUTES = {
  tuition: '/(parent)/tuition' as Href,
  parking: '/(parent)/parking' as Href,
  lunch: '/(parent)/lunch' as Href,
  schedule: '/(parent)/schedule' as Href,
  planner: '/(parent)/planner' as Href,
  exams: '/(parent)/exams' as Href,
  vocabDeferral: '/(parent)/vocab-deferral' as Href,
  inquiries: '/(parent)/inquiries' as Href,
  guidance: '/(parent)/guidance' as Href,
  notices: '/(parent)/notices' as Href,
  requests: '/(parent)/requests' as Href,
  linkChild: '/(parent)/link-child' as Href,
  notifications: '/notifications' as Href,
  account: '/account' as Href,
};

const LUNCH_TRAILING: Record<ParentLunchSummary, { label: string; tone: Tone } | null> = {
  closed: null,
  open: { label: '신청 가능', tone: 'ok' },
  unpaid: { label: '입금 대기', tone: 'warn' },
  claimed: { label: '입금 확인 중', tone: 'warn' },
  confirmed: { label: '신청 확정', tone: 'ok' },
};

const TUITION_TRAILING: Record<ParentTuitionSummary, { label: string; tone: Tone } | null> = {
  none: null,
  unpaid: { label: '결제 요청', tone: 'info' },
  overdue: { label: '미납', tone: 'bad' },
  onsite: { label: '현장 결제 신청', tone: 'warn' },
  paid: { label: '납부 완료', tone: 'ok' },
};

type Item = {
  href: Href;
  label: string;
  description?: string;
  icon: LucideIcon;
  tone: Tone;
  trailing?: ReactNode;
};

export default function ParentMenuScreen() {
  const { session } = useSession();
  const { children: kids, selected, select } = useParentChild();
  const childId = selected?.id ?? null;
  const summary = useChildQuery<ParentServicesSummary>(
    childId ? parentServicePaths.summary(childId) : null,
    childId,
  );
  const sum = summary.data;
  const parentName = session?.displayName?.trim() || '학부모';
  const { isWide } = useResponsive();

  const lunchTrailing = sum ? LUNCH_TRAILING[sum.lunch] : null;
  // 구버전 서버는 tuition 이 없고, 새 서버가 모르는 값을 보내도 배지만 빠진다
  const tuitionTrailing = sum?.tuition ? (TUITION_TRAILING[sum.tuition] ?? null) : null;
  const apply: Item[] = [
    {
      href: ROUTES.tuition,
      label: '수강료',
      description: '청구서 · 결제 · 납부 내역',
      icon: Receipt,
      tone: 'info',
      trailing: tuitionTrailing ? <Badge tone={tuitionTrailing.tone}>{tuitionTrailing.label}</Badge> : undefined,
    },
    // 주차장 계정이 설정된 시설에서만 (구버전 서버는 필드가 없어 숨김)
    ...(sum?.parking
      ? [
          {
            href: ROUTES.parking,
            label: '주차 등록',
            description: '방문 차량 주차 할인 등록',
            icon: Car,
            tone: 'gray' as Tone,
          },
        ]
      : []),
    {
      href: ROUTES.lunch,
      label: '점심 도시락',
      description: sum?.lunch === 'closed' ? '메뉴가 올라오면 신청할 수 있어요' : '주간 메뉴 신청 · 입금 안내',
      icon: Utensils,
      tone: 'warn',
      trailing: lunchTrailing ? <Badge tone={lunchTrailing.tone}>{lunchTrailing.label}</Badge> : undefined,
    },
    {
      href: ROUTES.schedule,
      label: '등원 스케줄',
      description: '주간 등하원·학원 일정 확인과 승인',
      icon: CalendarClock,
      tone: 'ok',
      trailing: sum?.schedule.pendingProposal ? (
        <Badge tone="brand" solid>
          승인 필요
        </Badge>
      ) : undefined,
    },
    {
      href: ROUTES.planner,
      label: '공부 계획',
      description: '자녀가 쓴 날짜별 계획과 완료 여부',
      icon: ListChecks,
      tone: 'brand',
    },
    {
      href: ROUTES.requests,
      label: '쪽잠·네트워크 신청 기록',
      description: '자녀가 신청한 내역과 승인 결과',
      icon: Moon,
      tone: 'info',
    },
    {
      href: ROUTES.exams,
      label: '모의고사 신청',
      description: '응시 신청 · 확정 · 좌석 확인',
      icon: GraduationCap,
      tone: 'violet',
      trailing: sum ? (
        sum.exams.openCount > 0 ? (
          <Text variant="t4-medium" color="neutralSubtle" tabular>
            접수 중 {sum.exams.openCount}건
          </Text>
        ) : sum.exams.appliedCount > 0 ? (
          <Text variant="t4-medium" color="neutralSubtle" tabular>
            신청 {sum.exams.appliedCount}건
          </Text>
        ) : undefined
      ) : undefined,
    },
    {
      href: ROUTES.vocabDeferral,
      label: '영단어 시험 연기',
      description: '사정이 있는 날 시험 일정 미루기',
      icon: CalendarOff,
      tone: 'gray',
    },
  ];

  const talk: Item[] = [
    {
      href: ROUTES.guidance,
      label: '지도 요청',
      description: '자녀 지도 부탁 · 전달·확인 내역',
      icon: ClipboardCheck,
      tone: 'ok',
    },
    {
      href: ROUTES.inquiries,
      label: '원장님께 문의',
      description: '상담 요청 · 출결 · 학습 문의',
      icon: MessageSquareText,
      tone: 'brand',
      trailing:
        sum && sum.inquiries.waitingCount > 0 ? (
          <Text variant="t4-medium" color="neutralSubtle" tabular>
            확인 대기 {sum.inquiries.waitingCount}
          </Text>
        ) : undefined,
    },
    {
      href: ROUTES.notices,
      label: '공지사항',
      description: '독서실 소식 · 이달의 입시 정보',
      icon: Megaphone,
      tone: 'info',
    },
  ];

  const kidsCard = (
    <Section title="연결된 자녀" flush>
      {kids.map((kid, i) => {
        const on = kid.id === childId;
        return (
          <Fragment key={kid.id}>
            {i > 0 && <Divider inset={space.x5} />}
            <ListRow
              onPress={kids.length > 1 ? () => select(kid.id) : undefined}
              leading={<Avatar name={kid.name} size={40} />}
              title={kid.name}
              description={childMeta(kid) || undefined}
              chevron={false}
              trailing={
                kids.length > 1 ? (
                  on ? (
                    <View style={s.selected}>
                      <Check size={16} strokeWidth={2.6} color={color.fg.brand} />
                      <Text variant="t4-bold" color="brand">
                        보는 중
                      </Text>
                    </View>
                  ) : (
                    <Text variant="t4-medium" color="neutralSubtle">
                      보기
                    </Text>
                  )
                ) : undefined
              }
            />
          </Fragment>
        );
      })}
      <ListRow
        href={ROUTES.linkChild}
        leading={<IconTile icon={UserPlus} tone="gray" />}
        title="자녀 추가 연결"
        description="독서실에서 받은 초대 코드가 필요해요"
      />
    </Section>
  );

  return (
    <Screen
      kind="tab"
      title="전체"
      maxWidth={isWide ? TABLET_WIDE : undefined}
      refreshing={summary.isRefreshing}
      onRefresh={() => {
        refreshBadges();
        void summary.refresh();
      }}>
      <Stack>
        {/* 프로필 + 연결된 자녀 */}
        <Section>
          <View style={s.profile}>
            <Avatar name={parentName} size={56} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="t7-bold" numberOfLines={1}>
                {parentName} 님
              </Text>
              <Text variant="t4-regular" color="neutralSubtle" numberOfLines={1} style={{ marginTop: space.x0_5 }}>
                학부모 계정 · 자녀 {kids.length}명
              </Text>
            </View>
          </View>
        </Section>

        {isWide ? (
          // 가로 태블릿: 자녀·신청 / 소통·설정 두 칸
          <DashGrid>
            <DashCol>
              {kidsCard}
              <MenuSection title="신청" items={apply} />
            </DashCol>
            <DashCol>
              <MenuSection title="소통" items={talk} />
              <AppSection />
            </DashCol>
          </DashGrid>
        ) : (
          <>
            {kidsCard}
            <MenuSection title="신청" items={apply} />
            <MenuSection title="소통" items={talk} />
            <AppSection />
          </>
        )}

        <Text variant="t2-regular" color="placeholder" align="center" style={s.footNote}>
          학부모님 본인 계정 전용 앱이에요. 다른 사람이 쓰는 기기라면{'\n'}다 쓴 뒤 꼭 로그아웃해 주세요.
        </Text>
      </Stack>
    </Screen>
  );
}

function MenuSection({ title, items }: { title: string; items: Item[] }) {
  return (
    <Section title={title} flush>
      {items.map((it) => (
        <ListRow
          key={it.label}
          href={it.href}
          leading={<IconTile icon={it.icon} tone={it.tone} />}
          title={it.label}
          description={it.description}
          trailing={it.trailing}
        />
      ))}
    </Section>
  );
}

/** 앱 설정 — 알림 · 계정·보안 · 로그아웃 */
function AppSection() {
  const router = useRouter();
  const { signOut } = useSession();
  const [busy, setBusy] = useState(false);

  const logout = async () => {
    if (busy) return;
    const ok = await confirm({
      title: '로그아웃할까요?',
      message: '다시 이용하려면 로그인해야 해요.',
      confirmText: '로그아웃',
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await signOut();
      router.replace('/(auth)');
    } catch (e) {
      toast(e instanceof Error ? e.message : '로그아웃하지 못했어요.', 'error');
      setBusy(false);
    }
  };

  return (
    <Section title="설정" flush>
      <ListRow
        href={ROUTES.notifications}
        leading={<IconTile icon={Bell} tone="gray" />}
        title="알림 설정"
        description="입퇴실 · 리포트 · 스케줄 알림"
      />
      <ListRow
        href={ROUTES.account}
        leading={<IconTile icon={ShieldCheck} tone="gray" />}
        title="계정·보안"
        description="로그인 정보 · 비밀번호 · 회원 탈퇴"
      />
      <ListRow
        onPress={() => void openHelpPage(SUPPORT_URL)}
        leading={<IconTile icon={Headset} tone="gray" />}
        title="고객센터"
        description="자주 묻는 질문 · 문의 방법"
      />
      <ListRow
        onPress={() => void logout()}
        leading={<IconTile icon={LogOut} tone="bad" />}
        title={
          <Text variant="t5-medium" color="critical">
            로그아웃
          </Text>
        }
        chevron={false}
      />
    </Section>
  );
}

const s = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.x4 },
  selected: { flexDirection: 'row', alignItems: 'center', gap: space.x1 },
  footNote: { paddingHorizontal: space.x6, paddingTop: space.x5 },
});
