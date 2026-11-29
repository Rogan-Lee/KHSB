import { useRouter, type Href } from 'expo-router';
import {
  AlertTriangle,
  CalendarCheck,
  CalendarOff,
  Check,
  ClipboardList,
  RotateCcw,
  SpellCheck,
  type LucideIcon,
} from 'lucide-react-native';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  Badge,
  BottomSheet,
  Button,
  color,
  IconTile,
  ListRow,
  Notice,
  Press,
  ProgressBar,
  radius,
  Section,
  space,
  StatGrid,
  Text,
  toast,
  type Tone,
} from '@/design';
import { fmtDateDow } from '@/features/student-life/format';
import {
  startVocabPlanItem,
  startVocabRetake,
  type StudentVocabPlanResponse,
  type VocabExtra,
  type VocabPlanItem,
} from '@/lib/api/student-learning';

import { fmtScore } from './format';

// 영단어 진도 — 학생 앱 시험 목록 위쪽(요약 · 밀린 과제 · 오늘 · 재시험 · 추가 과제).
// 무엇을 지금 볼 수 있는지(startable·needsReview)는 서버가 정한다(src/lib/vocab-plan.ts startableKeys).

type Plan = NonNullable<StudentVocabPlanResponse['plan']>;

const attemptRoute = (id: string) => `/(student)/vocab/${id}` as Href;

/** "YYYY-MM-DD" 두 날짜 사이 일수 */
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const DEFERRAL_ROUTE = '/(student)/vocab/deferral' as Href;

const ACTIONABLE_EXTRA = new Set<VocabExtra['status']>(['todo', 'overdue', 'retake']);

/** 학생이 지금 처리할 것들 — 화면 섹션과 머리말 숫자가 같은 기준을 쓴다 */
export function planBuckets(view: StudentVocabPlanResponse) {
  const items = view.plan?.items ?? [];
  return {
    overdue: items.filter((i) => i.status === 'overdue'),
    today: items.filter((i) => i.status === 'today'),
    retake: items.filter((i) => i.status === 'retake'),
    extras: view.extras.filter((e) => ACTIONABLE_EXTRA.has(e.status)),
    next: items.find((i) => i.status === 'upcoming') ?? null,
  };
}

// ─── 시작하기 (복습 체크 · 이어 보기 · 재시험) ──────────────────────────

export function usePlanActions() {
  const router = useRouter();
  const busy = useRef(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [review, setReview] = useState<VocabPlanItem | null>(null);

  const go = async (key: string, fn: () => Promise<{ attemptId: string }>) => {
    if (busy.current) return;
    busy.current = true;
    setBusyKey(key);
    try {
      const { attemptId } = await fn();
      router.push(attemptRoute(attemptId));
    } catch (e) {
      toast(e instanceof Error ? e.message : '시험을 시작하지 못했어요', 'error');
    } finally {
      busy.current = false;
      setBusyKey(null);
    }
  };

  return {
    busyKey,
    review,
    closeReview: () => setReview(null),
    start(item: VocabPlanItem) {
      if (item.openAttemptId) return router.push(attemptRoute(item.openAttemptId));
      if (item.needsReview) return setReview(item);
      void go(item.key, () => startVocabPlanItem({ kind: item.kind, dayFrom: item.dayFrom }));
    },
    confirmReview() {
      const item = review;
      if (!item) return;
      setReview(null);
      void go(item.key, () => startVocabPlanItem({ kind: item.kind, dayFrom: item.dayFrom, reviewed: true }));
    },
    retake(key: string, rootAttemptId: string | null, openAttemptId: string | null) {
      if (openAttemptId) return router.push(attemptRoute(openAttemptId));
      if (!rootAttemptId) return;
      void go(key, () => startVocabRetake(rootAttemptId));
    },
    open(attemptId: string) {
      router.push(attemptRoute(attemptId));
    },
  };
}

export type PlanActions = ReturnType<typeof usePlanActions>;

/** 일일 시험 전 직전 Day 복습 체크 — 체크해야 시작 버튼이 켜진다 */
export function ReviewSheet({ actions }: { actions: PlanActions }) {
  const item = actions.review;
  const [checked, setChecked] = useState(false);
  const close = () => {
    setChecked(false);
    actions.closeReview();
  };
  const label = item?.reviewLabel ?? '직전 Day';
  return (
    <BottomSheet
      open={item != null}
      onClose={close}
      title="복습하고 시작해요"
      description={item ? `${item.title} 시험 전에 ${label} 단어를 한 번 더 봐 주세요.` : undefined}
      footer={
        <>
          <Button variant="gray" size="lg" onPress={close} style={{ flex: 1 }}>
            취소
          </Button>
          <Button
            variant="primary"
            size="lg"
            disabled={!checked}
            onPress={() => {
              setChecked(false);
              actions.confirmReview();
            }}
            style={{ flex: 1 }}>
            시험 시작
          </Button>
        </>
      }>
      <Press
        onPress={() => setChecked((v) => !v)}
        scale={0}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        style={s.check}>
        <View style={[s.box, checked && s.boxOn]}>
          {checked ? <Check color={color.palette.staticWhite} size={16} strokeWidth={3} /> : null}
        </View>
        <Text variant="t5-regular" style={{ flex: 1 }}>
          {`${label} 복습했어요`}
        </Text>
      </Press>
    </BottomSheet>
  );
}

// ─── 요약 ─────────────────────────────────────────────────────────────

export function PlanSummaryCard({ view, plan }: { view: StudentVocabPlanResponse; plan: Plan }) {
  const { summary } = plan;
  const { next } = planBuckets(view);
  const done = summary.currentDay == null;
  const rate = summary.progressRate;
  return (
    <Section>
      <Text variant="t4-medium" color="neutralSubtle" numberOfLines={1}>
        {`${plan.courseName} · ${plan.bookName}`}
      </Text>
      <Text variant="t8-bold" tabular style={{ marginTop: space.x1 }}>
        {done ? (
          '모든 Day를 봤어요'
        ) : (
          <>
            Day{' '}
            <Text variant="t8-bold" color="brand" tabular>
              {summary.currentDay}
            </Text>
            <Text variant="t6-bold" color="neutralSubtle" tabular>
              {` / ${summary.totalDays}`}
            </Text>
          </>
        )}
      </Text>
      <ProgressBar
        value={summary.totalDays > 0 ? ((summary.currentDay ?? summary.totalDays + 1) - 1) / summary.totalDays : 0}
        style={{ marginTop: space.x3 }}
      />
      {next ? (
        <Text variant="t4-regular" color="neutralSubtle" tabular style={{ marginTop: space.x2 }}>
          {`다음 시험 ${next.title} · ${fmtDateDow(next.dueDate)}`}
        </Text>
      ) : null}
      <StatGrid
        style={{ marginTop: space.x4 }}
        items={[
          { label: '진도율', value: rate == null ? '—' : `${Math.round(rate * 100)}%` },
          {
            label: '밀린 과제',
            value: `${view.overdueCount}개`,
            tone: view.overdueCount > 0 ? 'critical' : 'neutral',
          },
          {
            label: '재시험',
            value: `${view.openRetakeCount}개`,
            tone: view.openRetakeCount > 0 ? 'warning' : 'neutral',
          },
        ]}
      />
    </Section>
  );
}

/** "시험 연기 신청" 진입 */
export function DeferralEntry() {
  return (
    <Section flush>
      <ListRow
        href={DEFERRAL_ROUTE}
        leading={<IconTile icon={CalendarOff} tone="gray" />}
        title="시험 연기 신청"
        description="사정이 있어 못 보는 날은 미리 신청해 주세요"
      />
    </Section>
  );
}

// ─── 섹션들 ───────────────────────────────────────────────────────────

const ITEM_ICON: Record<VocabPlanItem['status'], { icon: LucideIcon; tone: Tone }> = {
  overdue: { icon: AlertTriangle, tone: 'bad' },
  today: { icon: SpellCheck, tone: 'brand' },
  retake: { icon: RotateCcw, tone: 'warn' },
  passed: { icon: Check, tone: 'ok' },
  upcoming: { icon: CalendarCheck, tone: 'gray' },
};

function PlanRow({ item, today, actions }: { item: VocabPlanItem; today: string; actions: PlanActions }) {
  const busy = actions.busyKey === item.key;
  const meta = ITEM_ICON[item.status] ?? ITEM_ICON.upcoming;

  let badge: { label: string; tone: Tone };
  let desc: string;
  let action;
  if (item.status === 'retake') {
    badge = { label: `재시험 ${item.retakeRounds + 1}차`, tone: 'warn' };
    desc = `최근 ${fmtScore(item.latestScore)}점 · 통과 ${item.passScore}점`;
    action = (
      <Button
        size="sm"
        variant="weak"
        loading={busy}
        onPress={() => actions.retake(item.key, item.rootAttemptId, item.openAttemptId)}
        accessibilityLabel={`${item.title} 재시험 보기`}>
        {item.openAttemptId ? '이어 보기' : '재시험 보기'}
      </Button>
    );
  } else {
    const late = item.status === 'overdue' ? daysBetween(item.dueDate, today) : 0;
    badge = item.status === 'overdue' ? { label: `${late}일 밀림`, tone: 'bad' } : { label: '오늘', tone: 'brand' };
    desc = `${fmtDateDow(item.dueDate)} 예정${item.kind === 'WEEKLY' ? ' · 주간 점검' : ''}`;
    if (!item.startable) desc += ' · 앞 시험을 먼저 봐 주세요';
    action = item.startable ? (
      <Button
        size="sm"
        variant="primary"
        loading={busy}
        onPress={() => actions.start(item)}
        accessibilityLabel={`${item.title} ${item.openAttemptId ? '이어 보기' : '시험 보기'}`}>
        {item.openAttemptId ? '이어 보기' : '시험 보기'}
      </Button>
    ) : (
      <Button size="sm" variant="gray" disabled accessibilityLabel={`${item.title} 대기`}>
        대기
      </Button>
    );
  }

  return (
    <ListRow
      leading={<IconTile icon={meta.icon} tone={meta.tone} />}
      meta={<Badge tone={badge.tone}>{badge.label}</Badge>}
      title={item.title}
      description={
        <Text variant="t4-regular" color="neutralSubtle" tabular>
          {desc}
        </Text>
      }
      trailing={action}
      muted={!item.startable && item.status !== 'retake'}
    />
  );
}

const EXTRA_BADGE: Record<string, { label: string; tone: Tone }> = {
  todo: { label: '추가 과제', tone: 'info' },
  overdue: { label: '마감 지남', tone: 'bad' },
  retake: { label: '재시험', tone: 'warn' },
};

function ExtraRow({ extra, actions }: { extra: VocabExtra; actions: PlanActions }) {
  const key = `EXTRA:${extra.attemptId}`;
  const badge = EXTRA_BADGE[extra.status] ?? EXTRA_BADGE.todo;
  const retake = extra.status === 'retake';
  const desc = retake
    ? `최근 ${fmtScore(extra.latestScore)}점${extra.passScore != null ? ` · 통과 ${extra.passScore}점` : ''}`
    : extra.dueDate
      ? `${fmtDateDow(extra.dueDate)} 마감`
      : '마감 없음';
  return (
    <ListRow
      leading={<IconTile icon={ClipboardList} tone={badge.tone} />}
      meta={<Badge tone={badge.tone}>{badge.label}</Badge>}
      title={extra.title}
      description={
        <Text variant="t4-regular" color="neutralSubtle" tabular>
          {desc}
        </Text>
      }
      trailing={
        <Button
          size="sm"
          variant={retake ? 'weak' : 'primary'}
          loading={actions.busyKey === key}
          onPress={() =>
            retake
              ? actions.retake(key, extra.attemptId, extra.openAttemptId)
              : actions.open(extra.openAttemptId ?? extra.attemptId)
          }
          accessibilityLabel={`${extra.title} ${retake ? '재시험 보기' : '시험 보기'}`}>
          {retake ? (extra.openAttemptId ? '이어 보기' : '재시험 보기') : '시험 보기'}
        </Button>
      }
    />
  );
}

/** 밀린 과제 → 오늘 → 재시험 → 추가 과제. 빈 묶음은 숨기고, 오늘이 비면 한 줄 안내 */
export function PlanSections({ view, actions }: { view: StudentVocabPlanResponse; actions: PlanActions }) {
  const { overdue, today, retake, extras } = planBuckets(view);
  const summary = view.plan?.summary;
  return (
    <>
      {overdue.length > 0 && (
        <Section title="밀린 과제" description="오래된 순서예요" flush>
          <Notice tone="warn" icon={AlertTriangle} style={s.notice}>
            밀린 과제가 있어요. 오래된 것부터 봐 주세요
          </Notice>
          {overdue.map((i) => (
            <PlanRow key={i.key} item={i} today={view.today} actions={actions} />
          ))}
        </Section>
      )}

      {view.plan &&
        (today.length > 0 ? (
          <Section title="오늘" flush>
            {today.map((i) => (
              <PlanRow key={i.key} item={i} today={view.today} actions={actions} />
            ))}
          </Section>
        ) : (
          <Section>
            <Text variant="t5-medium" color="neutralMuted">
              {summary?.dueToday ? '오늘 시험을 다 봤어요' : '오늘은 볼 시험이 없어요'}
            </Text>
          </Section>
        ))}

      {retake.length > 0 && (
        <Section title="재시험" description="통과할 때까지 틀린 단어로 다시 봐요" flush>
          {retake.map((i) => (
            <PlanRow key={i.key} item={i} today={view.today} actions={actions} />
          ))}
        </Section>
      )}

      {extras.length > 0 && (
        <Section title="추가 과제" description="선생님이 따로 낸 시험이에요" flush>
          {extras.map((e) => (
            <ExtraRow key={e.attemptId} extra={e} actions={actions} />
          ))}
        </Section>
      )}
    </>
  );
}

const s = StyleSheet.create({
  notice: { marginHorizontal: space.x4, marginBottom: space.x2 },
  check: { flexDirection: 'row', alignItems: 'center', gap: space.x3, minHeight: 44 },
  box: {
    width: 24,
    height: 24,
    borderRadius: radius.r1_5,
    borderWidth: 1.5,
    borderColor: color.stroke.neutralMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: color.bg.brandSolid, borderColor: color.bg.brandSolid },
});
