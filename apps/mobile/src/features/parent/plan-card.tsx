import { useRouter, type Href } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Press, Section, SectionAction, Skeleton, Text, color, radius, space } from '@/design';
import { useChildQuery } from '@/features/parent/child-query';
import { addDays, dayShort, duration, kstToday } from '@/features/parent/today-format';
import { mondayOf, progressOf, SUBJECTS, visible } from '@/features/student-planner/planner';
import { DAY_LABELS, dotColor, dowOf } from '@/features/student-plan/format';
import { parentApi } from '@/lib/api/parent-today';
import type { DailyPlan, PlanItem, PlansRangeResponse, TimerState } from '@/lib/api/student-plan';

const MAX_ITEMS = 6;

/** 자녀 공부 계획 전체 보기((parent)/planner) — 날짜(YYYY-MM-DD)를 주면 그날로 열린다 */
const plannerHref = (date?: string) => `/(parent)/planner${date ? `?date=${date}` : ''}` as Href;

/** 학부모 홈 — 자녀가 쓴 이번 주 공부 계획(읽기 전용): 오늘 할 일 + 월~일 달성 */
export function ChildPlanCard({ studentId }: { studentId: string }) {
  const router = useRouter();
  const monday = mondayOf(kstToday());
  const q = useChildQuery<PlansRangeResponse>(parentApi.plans(studentId, monday, addDays(monday, 6)), studentId);
  const data = q.data;
  const todayPlan = data?.days.find((d) => d.date === data.today);
  // 빈 text 는 대시보드 시간표가 만든 빈 줄 — 세지 않는다
  const items = visible(todayPlan?.items ?? []);
  const done = items.filter((it) => it.done).length;
  const timer = useChildQuery<TimerState>(parentApi.timer(studentId), studentId).data;

  return (
    <Section
      title="공부 계획"
      description={
        !data ? undefined : items.length > 0 ? `오늘 ${items.length}개 중 ${done}개 완료` : '오늘 계획이 아직 없어요'
      }
      action={<SectionAction href={plannerHref()}>전체 보기</SectionAction>}>
      {!data ? (
        q.isLoading ? (
          <View style={{ gap: space.x3 }}>
            <Skeleton style={{ height: 20, width: 200 }} />
            <Skeleton style={{ height: 20, width: 160 }} />
            <Skeleton style={{ height: 48, borderRadius: radius.r3 }} />
          </View>
        ) : (
          <Text variant="t4-regular" color="neutralSubtle">
            {q.error ?? '공부 계획을 불러오지 못했어요.'}
          </Text>
        )
      ) : (
        <View style={{ gap: space.x4 }}>
          {timer && <TimerLines timer={timer} />}
          {items.length > 0 && (
            <View style={{ gap: space.x2 }}>
              {items.slice(0, MAX_ITEMS).map((it, i) => (
                <PlanLine key={it.id || `i${i}`} item={it} />
              ))}
              {items.length > MAX_ITEMS && (
                <Text variant="t3-regular" color="neutralSubtle">
                  외 {items.length - MAX_ITEMS}개
                </Text>
              )}
            </View>
          )}
          <PlanWeekStrip
            days={data.days}
            today={data.today}
            onPressDay={(date) => router.push(plannerHref(date))}
          />
        </View>
      )}
    </Section>
  );
}

/**
 * 계획 한 줄(읽기 전용) — 상자는 완료 표시일 뿐 누를 수 없다.
 * full: 전체 보기 화면용 — 글을 줄이지 않고 목표 시간도 보인다.
 */
export function PlanLine({ item, full = false }: { item: PlanItem; full?: boolean }) {
  const size = full ? 't5' : 't4';
  return (
    <View
      accessible
      style={s.item}
      accessibilityLabel={`${item.subject ? `${item.subject} ` : ''}${item.text} ${item.done ? '완료' : '아직'}`}>
      <View style={[s.box, item.done && s.boxOn]}>
        {item.done && <Check color={color.palette.staticWhite} size={12} strokeWidth={3} />}
      </View>
      <View style={[s.dot, { backgroundColor: dotColor(item.colorCode) }]} />
      <Text
        variant={`${size}-regular`}
        color={item.done ? 'neutralSubtle' : 'neutral'}
        numberOfLines={full ? undefined : 1}
        style={[{ flex: 1, minWidth: 0 }, item.done && s.strike]}>
        {item.subject && !item.text.startsWith(item.subject) ? (
          <Text variant={`${size}-medium`} color="neutralSubtle">
            {item.subject}
            {'  '}
          </Text>
        ) : null}
        {item.text}
      </Text>
      {full && item.duration ? (
        <Text variant="t3-medium" color="neutralSubtle" tabular>
          {duration(item.duration)}
        </Text>
      ) : null}
    </View>
  );
}

/** 지금 시각 — 1분마다 (student-life/network-sections 와 같은 방식) */
function useNow(intervalMs = 60_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** 공부 타이머 — 지금 공부 중인지 + 오늘 과목별 합계. 아무것도 없으면 그리지 않는다 */
function TimerLines({ timer }: { timer: TimerState }) {
  const tick = useNow();
  // 기기 시계 대신 서버 시각 기준 — 응답이 올 때의 서버·기기 차이를 기억해 둔다(렌더 중 파생 상태)
  const [base, setBase] = useState({ key: timer.now, offset: Date.parse(timer.now) - tick });
  if (base.key !== timer.now) setBase({ key: timer.now, offset: Date.parse(timer.now) - tick });
  // ponytail: 1분 단위 갱신이라 경과 시간이 최대 1분 어긋날 수 있다 — 분 단위 표시라 둔다
  const active = timer.active;
  const elapsed = active ? Math.max(0, Math.floor((tick + base.offset - Date.parse(active.startedAt)) / 60_000)) : 0;
  if (!active && timer.totalMinutes === 0) return null;

  return (
    <View style={{ gap: space.x2 }}>
      {active && (
        <View style={s.liveRow}>
          <View style={[s.dot, { backgroundColor: color.bg.brandSolid }]} />
          <Text variant="t4-bold" color="brand" style={{ flex: 1, minWidth: 0 }} numberOfLines={1}>
            {`지금 ${active.subject ?? '과목 없음'} 공부 중 · ${elapsed > 0 ? `${duration(elapsed)}째` : '방금 시작'}`}
          </Text>
        </View>
      )}
      {timer.totalMinutes > 0 && (
        <View style={{ gap: space.x1_5 }}>
          <Text variant="t4-medium" color="neutralMuted">
            {`오늘 타이머 ${duration(timer.totalMinutes)}`}
          </Text>
          <View style={s.subjects}>
            {timer.bySubject.map((b) => {
              const sub = SUBJECTS.find((x) => x.name === b.subject);
              return (
                <View key={b.subject ?? '-'} style={s.subject}>
                  <View style={[s.dot, { backgroundColor: sub ? dotColor(sub.color) : color.fg.placeholder }]} />
                  <Text variant="t3-medium" color="neutralSubtle">
                    {`${b.subject ?? '과목 없음'} ${duration(b.minutes)}`}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      )}
    </View>
  );
}

/**
 * 월~일 요일 줄 — 요일마다 완료 수/전체 수. 요일을 누르면 onPressDay(그 날짜).
 * selected 를 주면 날짜를 고르는 줄이 된다(전체 보기 화면): 날짜 숫자와 고른 날 표시가 붙고, 아직 오지 않은 날도 흐리게 하지 않는다.
 */
export function PlanWeekStrip({
  days,
  today,
  selected,
  onPressDay,
}: {
  days: DailyPlan[];
  today: string;
  selected?: string;
  onPressDay: (date: string) => void;
}) {
  const picker = selected !== undefined;
  return (
    <View style={s.strip}>
      {days.map((d) => {
        const { total, done, ratio } = progressOf(d.items);
        const isToday = d.date === today;
        const on = d.date === selected;
        return (
          <Press
            key={d.date}
            onPress={() => onPressDay(d.date)}
            scale={0}
            pressedBg
            accessibilityRole="button"
            accessibilityState={picker ? { selected: on } : undefined}
            accessibilityLabel={`${dayShort(d.date)}${isToday ? ' 오늘' : ''}, ${total ? `${total}개 중 ${done}개 완료` : '계획 없음'}`}
            style={[s.day, !picker && d.date > today && { opacity: 0.5 }]}>
            <Text variant="t3-bold" color={isToday ? 'brand' : 'neutralSubtle'}>
              {DAY_LABELS[dowOf(d.date)]}
            </Text>
            {picker && (
              <View style={[s.date, on && { backgroundColor: color.bg.neutralInverted }]}>
                <Text variant="t5-bold" tabular color={on ? 'neutralInverted' : isToday ? 'brand' : 'neutral'}>
                  {Number(d.date.slice(8))}
                </Text>
              </View>
            )}
            <View style={s.track}>
              <View
                style={[
                  s.fill,
                  { width: `${Math.round(ratio * 100)}%`, backgroundColor: isToday ? color.bg.brandSolid : color.bg.positiveSolid },
                ]}
              />
            </View>
            <Text variant="t2-medium" color={total ? 'neutralMuted' : 'placeholder'} tabular>
              {total ? `${done}/${total}` : '–'}
            </Text>
          </Press>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: space.x2, minHeight: 24 },
  box: {
    width: 18,
    height: 18,
    borderRadius: radius.r1_5,
    borderWidth: 1.5,
    borderColor: color.stroke.neutralMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: color.bg.brandSolid, borderColor: color.bg.brandSolid },
  dot: { width: space.x2, height: space.x2, borderRadius: radius.full },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: space.x2 },
  subjects: { flexDirection: 'row', flexWrap: 'wrap', gap: space.x3 },
  subject: { flexDirection: 'row', alignItems: 'center', gap: space.x1_5 },
  strike: { textDecorationLine: 'line-through', textDecorationColor: color.fg.placeholder },
  // 칸 사이 간격·위아래 여백을 칸 안쪽 여백으로 넣어 누르는 자리를 넓힌다(7칸이라 너비는 화면이 정한다)
  strip: {
    flexDirection: 'row',
    paddingHorizontal: space.x1,
    borderRadius: radius.r4,
    backgroundColor: color.bg.layerFill,
  },
  day: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: space.x1_5,
    paddingHorizontal: space.x1,
    paddingVertical: space.x3,
    borderRadius: radius.r3,
  },
  date: { width: space.x8, height: space.x8, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  track: { width: '100%', height: 4, borderRadius: radius.full, backgroundColor: color.stroke.neutralWeak, overflow: 'hidden' },
  fill: { height: 4, borderRadius: radius.full },
});
