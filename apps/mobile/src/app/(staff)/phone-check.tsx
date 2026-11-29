import { Check, RotateCcw, ScanLine, Search, SearchX, ShieldCheck, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, ScrollView, StyleSheet, View } from 'react-native';

import {
  Badge,
  BottomSheet,
  Button,
  Chip,
  ChipGroup,
  color,
  Columns,
  confirm,
  duration,
  EmptyState,
  ErrorState,
  GroupLabel,
  Press,
  radius,
  Screen,
  Section,
  Segmented,
  Skeleton,
  space,
  Stack,
  StatGrid,
  TABLET_WIDE,
  Text,
  TextField,
  toast,
  TONE_SOFT,
  type FgColor,
  type Tone,
} from '@/design';
import { errorText, useOptimistic, usePullRefresh } from '@/features/staff-home/hooks';
import { OfflineOpsLocked, useOfflineOpsAllowed } from '@/features/staff-ops/access';
import { FooterSlot, useSheetSession } from '@/features/staff-ops/attendance-controls';
import { DateStepper } from '@/features/staff-ops/merit-sheet';
import {
  clockLabel,
  completionTargets,
  currentPeriodNo,
  isMismatch,
  kstHHMM,
  listStatus,
  lockerLayout,
  minutesBetween,
  mismatchText,
  periodLabel,
  slotKind,
  stateText,
  sweepTap,
  type ListStatus,
  type LockerSlot,
  type SlotKind,
} from '@/features/staff-ops/phone-locker';
import { matchesStudent, shiftDateKey, todayKstKey } from '@/features/staff-ops/status';
import {
  bulkPhoneSubmitted,
  clearPhoneCheck,
  phoneCheckPath,
  setPhoneCheck,
  type PhoneCheckPeriod,
  type PhoneCheckRecord,
  type PhoneCheckResponse,
  type PhoneCheckRow,
  type PhoneCheckStatus,
  type PhoneSlotState,
} from '@/lib/api/staff-ops';
import { useMobileQuery } from '@/lib/mobile-api';
import { useResponsive } from '@/lib/responsive';

// 휴대폰 검사 — 보관함 앞에서 화면(지금 있어야 할 모습)과 실제를 대조해 다른 칸만 누른다.
// 칸 판정 규칙은 @/features/staff-ops/phone-locker (서버 src/lib/phone-locker.ts 와 같음).

const CELL_H = 52;
const GAP = 6;
const ROW_NO_W = 24;
const GROUP = 5;
const GROUP_GAP = 12;
const CABINET_PAD = space.x2;

type Mode = 'locker' | 'list';
const MODES: { value: Mode; label: string }[] = [
  { value: 'locker', label: '보관함' },
  { value: 'list', label: '목록' },
];

const META: Record<PhoneCheckStatus, { label: string; tone: Tone }> = {
  SUBMITTED: { label: '제출', tone: 'ok' },
  NOT_SUBMITTED: { label: '미제출', tone: 'bad' },
  EXEMPT: { label: '면제', tone: 'info' },
  ABSENT: { label: '미입실', tone: 'gray' },
};
const ALL: PhoneCheckStatus[] = ['SUBMITTED', 'NOT_SUBMITTED', 'EXEMPT', 'ABSENT'];
const TOGGLES: PhoneCheckStatus[] = ['SUBMITTED', 'NOT_SUBMITTED', 'EXEMPT'];

/** 휴대폰 검사 — 교시별 보관함 대조(검사 모드) · 학생별 목록 */
export default function StaffPhoneCheckScreen() {
  const allowed = useOfflineOpsAllowed();
  if (!allowed) return <OfflineOpsLocked title="휴대폰 검사" />;
  return <PhoneCheckBoard />;
}

function PhoneCheckBoard() {
  const { isTablet } = useResponsive();
  const gutter = isTablet ? space.x6 : space.x4; // Screen 본문 좌우 여백과 같게 (가로 스크롤 줄을 끝까지)
  const today = todayKstKey();
  const [date, setDate] = useState(today);
  const [period, setPeriod] = useState<number | 'current'>('current');
  const [mode, setMode] = useState<Mode>('locker');
  const [sweeping, setSweeping] = useState(false);
  const [busy, setBusy] = useState<'start' | 'finish' | null>(null);
  const [sheet, setSheet] = useState<{ id: string; open: boolean } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // 검사 모드에서 칸을 처음 누르기 전 기록 — 다시 누르면 이걸로 되돌린다
  const before = useRef(new Map<string, PhoneCheckRecord>());
  // 학생별 저장 줄 — 빠르게 두 번 누르면 요청이 순서대로 도착하게
  const queue = useRef(new Map<string, Promise<unknown>>());

  const { data, error, refresh, retry } = useMobileQuery<PhoneCheckResponse>(phoneCheckPath(date, period));
  const { refreshing, onRefresh } = usePullRefresh(refresh);
  // 누른 즉시 반영 — 새로 받아 오면 비워진다
  const [over, setOver] = useOptimistic<PhoneCheckRecord>(data);

  // 30초마다 시계만 본다(교시 자동 넘김 · "N분 뒤"). 앱이 다시 앞에 오면 새로고침.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') return;
      setNow(Date.now());
      void refresh();
    });
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [refresh]);

  const fresh = data !== null && data.date === date && (period === 'current' || data.period === period);
  const rows = useMemo(
    () => (data ? data.rows.map((r) => (r.studentId in over ? { ...r, record: over[r.studentId] } : r)) : []),
    [data, over]
  );
  const rowsById = useMemo(() => new Map(rows.map((r) => [r.studentId, r])), [rows]);
  const tally = useMemo(() => {
    const c: Record<SlotKind, number> = { todo: 0, ok: 0, exempt: 0, missing: 0, away: 0, extra: 0 };
    for (const r of rows) c[slotKind(r)] += 1;
    return c;
  }, [rows]);
  const layout = useMemo(() => {
    const { shelves, leftovers } = lockerLayout(data?.locker ?? [], rows);
    const rest: LockerSlot[][] = [];
    for (let i = 0; i < leftovers.length; i += GROUP) {
      rest.push(leftovers.slice(i, i + GROUP).map((r) => ({ seat: r.seat?.trim() ?? '', row: r })));
    }
    return { shelves, rest, restCount: leftovers.length };
  }, [data?.locker, rows]);
  const mismatches = useMemo(() => rows.filter((r) => isMismatch(slotKind(r))), [rows]);
  const targets = useMemo(() => completionTargets(rows), [rows]);

  const isToday = date === today;
  const hhmm = kstHHMM(now);
  const sameDay = data !== null && data.date === date;
  // 기기 시계가 서버보다 늦어도 서버가 알려 준 지금 교시보다 뒤로 가지 않게
  const nowNo = sameDay && isToday ? Math.max(currentPeriodNo(data.periods, hhmm), data.currentPeriod ?? 0) : null;
  const live = fresh && data.live;
  const inSweep = sweeping && live;
  const selectedNo = period === 'current' ? (sameDay ? data.period : null) : period;

  // 교시 자동 넘김 — 오늘 지금 교시를 보고 있었고 검사 중이 아니면 새 교시로 (렌더 중 파생 상태)
  if (
    fresh &&
    !inSweep &&
    isToday &&
    data.period === data.currentPeriod &&
    nowNo !== null &&
    nowNo !== data.currentPeriod &&
    period !== nowNo
  ) {
    setPeriod(nowNo);
  }

  const changeDate = (next: string) => {
    setSweeping(false);
    setDate(next);
    setPeriod('current');
  };
  const changePeriod = (no: number) => {
    if (no === selectedNo) return;
    setSweeping(false);
    setPeriod(no);
  };
  const changeMode = (next: Mode) => {
    setSweeping(false);
    setMode(next);
  };

  /** 한 학생 기록 저장(null = 지우기) — 바로 반영하고, 실패하면 되돌리고 알린다 */
  const save = async (row: PhoneCheckRow, next: PhoneCheckRecord) => {
    if (!data) return false;
    const id = row.studentId;
    const prev = id in over ? over[id] : undefined;
    const q = { date: data.date, period: data.period };
    setOver(id, next);
    const job = (queue.current.get(id) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() =>
        next ? setPhoneCheck(id, { ...q, status: next.status, note: next.note }) : clearPhoneCheck(id, q)
      );
    queue.current.set(id, job);
    try {
      await job;
      return true;
    } catch (e) {
      setOver(id, prev);
      toast(errorText(e, '저장하지 못했어요'), 'error');
      return false;
    }
  };

  const tapCell = (id: string) => {
    const row = rowsById.get(id);
    if (!row) return;
    if (!inSweep) {
      setSheet({ id, open: true });
      return;
    }
    const kind = slotKind(row);
    if (!isMismatch(kind) && !before.current.has(id)) before.current.set(id, row.record);
    void save(row, sweepTap(kind, before.current.get(id)));
  };

  const toggleList = (id: string, status: PhoneCheckStatus) => {
    const row = rowsById.get(id);
    if (!row) return;
    void save(row, { status, note: status === 'NOT_SUBMITTED' ? (row.record?.note ?? null) : null });
  };

  const saveNote = async (id: string, note: string | null) => {
    const row = rowsById.get(id);
    if (row && (await save(row, { status: 'NOT_SUBMITTED', note }))) toast('사유를 저장했어요', 'success');
  };

  const exempt = async (id: string) => {
    const row = rowsById.get(id);
    if (!row) return;
    before.current.delete(id); // 면제로 바꾼 칸은 다시 누르면 면제로 되돌아오게
    if (await save(row, { status: 'EXEMPT', note: null })) toast(`${row.name} 학생을 면제로 기록했어요`, 'success');
  };

  // 메모된 칸·행에 넘길 고정 함수 — 탭마다 칸 90개가 다시 그려지지 않게
  const handlers = useRef({ tapCell, toggleList });
  useLayoutEffect(() => {
    handlers.current = { tapCell, toggleList };
  });
  const onCell = useCallback((id: string) => handlers.current.tapCell(id), []);
  const onToggle = useCallback((id: string, st: PhoneCheckStatus) => handlers.current.toggleList(id, st), []);
  const onOpen = useCallback((id: string) => setSheet({ id, open: true }), []);

  const startSweep = async () => {
    if (busy) return;
    setBusy('start');
    await refresh();
    before.current = new Map();
    setSweeping(true);
    setBusy(null);
  };

  /** 나머지 기록 — 검사 완료(검사 모드) · 목록의 일괄 제출. 기록 없는 학생만 제출(앞 교시 면제는 면제) */
  const recordRest = async (via: 'sweep' | 'list') => {
    if (!data || busy) return;
    const p = periodLabel(data.period);
    const { submitted, exempt: exemptIds } = targets;
    const m = tally.missing + tally.extra;
    const message = [
      submitted.length > 0 && `확인 전 ${submitted.length}명은 '제출'로 기록돼요.`,
      exemptIds.length > 0 && `앞 교시에 면제였던 ${exemptIds.length}명은 '면제'로 이어 가요.`,
      via === 'sweep' && m > 0 && `다른 칸 ${m}곳은 이미 기록됐어요.`,
    ]
      .filter(Boolean)
      .join(' ');
    const ok = await confirm(
      via === 'sweep'
        ? {
            title: `${p} 검사를 마칠까요?`,
            message: message || '모든 칸이 이미 기록돼 있어요.',
            confirmText: '완료',
            cancelText: '더 볼게요',
          }
        : {
            title: `자리에 있는 ${submitted.length + exemptIds.length}명을 기록할까요?`,
            message,
            confirmText: '기록하기',
          }
    );
    if (!ok) return;
    setBusy('finish');
    try {
      if (submitted.length + exemptIds.length > 0) {
        await bulkPhoneSubmitted({ date: data.date, period: data.period, studentIds: submitted, exemptIds });
        submitted.forEach((id) => setOver(id, { status: 'SUBMITTED', note: null }));
        exemptIds.forEach((id) => setOver(id, { status: 'EXEMPT', note: null }));
      }
      toast(`${p} 검사를 기록했어요`, 'success');
      if (via === 'sweep') setSweeping(false);
      void refresh();
    } catch (e) {
      toast(errorText(e, '기록하지 못했어요'), 'error');
    } finally {
      setBusy(null);
    }
  };

  // ─── 요약 ───
  const p = data ? periodLabel(data.period) : '';
  // 웹과 같은 기준: 일치 = 기록된 제출·면제, 확인 전 = 완료 때 기록될 학생(앞 교시 면제를 이어 받을 학생 포함)
  const restCount = targets.submitted.length + targets.exempt.length;
  const mismatchCount = tally.missing + tally.extra;
  const matched = rows.filter((r) => {
    const k = slotKind(r);
    return !!r.record && (k === 'ok' || k === 'exempt');
  }).length;
  const hasRecord = rows.some((r) => r.record);
  const done = restCount === 0 && hasRecord;
  const partial = !done && (matched > 0 || mismatchCount > 0) && restCount > 0;
  const badge: { label: string; tone: Tone } = inSweep
    ? { label: '검사 중', tone: 'brand' }
    : done
      ? { label: '완료', tone: 'ok' }
      : partial
        ? { label: `${restCount}명 남음`, tone: 'warn' }
        : { label: '검사 전', tone: 'gray' };
  const slot = data?.periods.find((x) => x.no === data.period);
  const here = rows.filter((r) => r.checkedIn).length;
  const summaryLine =
    (done || partial) && data?.lastCheck
      ? `${clockLabel(data.lastCheck.at)}${data.lastCheck.by ? ` · ${data.lastCheck.by}` : ''}`
      : `${slot ? `${slot.start}~${slot.end} · ` : ''}자리에 ${here}명`;
  const next = live && done && !inSweep && isToday ? data.periods.find((x) => x.start > hhmm) : undefined;
  const nextLine = next
    ? `다음 검사 ${periodLabel(next.no)} ${next.start} · ${untilText(minutesBetween(hhmm, next.start))}`
    : null;
  // ─── 하단 버튼 ───
  const lockerCta = !live ? null : inSweep ? (
    <Button
      block
      loading={busy === 'finish'}
      onPress={() => void recordRest('sweep')}
      accessibilityLabel={mismatchCount > 0 ? `검사 완료, 다른 칸 ${mismatchCount}곳` : '검사 완료'}>
      <View style={s.ctaLabel}>
        <Text variant="t6-bold" color="staticWhite" numberOfLines={1}>
          검사 완료
        </Text>
        {mismatchCount > 0 && (
          <Text variant="t4-medium" color="staticWhite" tabular numberOfLines={1}>
            {`다른 칸 ${mismatchCount}`}
          </Text>
        )}
      </View>
    </Button>
  ) : done ? (
    <Button block variant="gray" icon={RotateCcw} loading={busy === 'start'} onPress={() => void startSweep()}>
      다시 검사
    </Button>
  ) : (
    <Button block icon={ScanLine} loading={busy === 'start'} onPress={() => void startSweep()}>
      {`${p} 검사 시작`}
    </Button>
  );
  const listCta =
    here === 0 ? null : (
      <Button
        block
        icon={Check}
        loading={busy === 'finish'}
        disabled={restCount === 0}
        onPress={() => void recordRest('list')}>
        {restCount > 0 ? `자리에 있는 ${restCount}명 제출 처리` : '자리에 있는 학생을 모두 기록했어요'}
      </Button>
    );
  // 태블릿 보관함 보기는 오른쪽 요약 카드 안에, 나머지는 화면 하단 고정
  const ctaInCard = isTablet && mode === 'locker';
  const cta = mode === 'locker' ? lockerCta : listCta;
  const footer = fresh && cta && !ctaInCard ? cta : undefined;

  const summary = data && (
    <Section
      title={`${p} 검사`}
      description={summaryLine}
      action={
        <Badge tone={badge.tone} size="md">
          {badge.label}
        </Badge>
      }>
      <StatGrid
        items={[
          { label: '기록과 일치', value: matched },
          { label: '다른 칸', value: mismatchCount, tone: mismatchCount ? 'critical' : 'neutral' },
          { label: '확인 전', value: restCount, tone: restCount && (inSweep || partial) ? 'warning' : 'neutral' },
        ]}
      />
      {nextLine && (
        <Text variant="t3-regular" color="neutralSubtle" align="center" tabular style={s.summaryNote}>
          {nextLine}
        </Text>
      )}
      {mode === 'locker' && fresh && !data.live && (
        <Text variant="t3-regular" color="neutralSubtle" align="center" style={s.summaryNote}>
          지난 검사예요. 칸을 눌러 하나씩 고칠 수 있어요.
        </Text>
      )}
      {ctaInCard && lockerCta && <View style={{ marginTop: space.x4 }}>{lockerCta}</View>}
    </Section>
  );

  const sweepBar = inSweep && (
    <View style={s.sweepBar}>
      <ScanLine color={color.fg.brand} size={20} strokeWidth={2.2} />
      <Text variant="t4-medium" color="brandContrast" style={{ flex: 1 }}>
        실제와 다른 칸만 눌러요. 다시 누르면 되돌려요.
      </Text>
      <Button size="xs" variant="dark" onPress={() => setSweeping(false)}>
        그만
      </Button>
    </View>
  );

  const grid = (
    <Section style={inSweep ? s.sweepRing : undefined}>
      <Text variant="t3-regular" color="neutralSubtle" style={{ marginBottom: space.x3 }}>
        앞에서 본 모습 그대로 · 1줄 = 선반 1개
      </Text>
      <LockerGrid shelves={layout.shelves} numbered onCell={onCell} />
      <Legend />
    </Section>
  );

  const leftovers = layout.restCount > 0 && (
    <Section title={`보관함에 없는 학생 ${layout.restCount}명`} description="좌석이 없거나 보관함 배치에 없는 좌석이에요">
      <LockerGrid shelves={layout.rest} numbered={false} onCell={onCell} />
    </Section>
  );

  const mismatch = <MismatchCard rows={mismatches} onNote={saveNote} onExempt={exempt} />;

  const body =
    mode === 'list' ? (
      <Stack>
        {summary}
        <ListView rows={rows} bleed={gutter} onToggle={onToggle} onOpen={onOpen} />
      </Stack>
    ) : isTablet ? (
      <Columns
        left={
          <>
            {grid}
            {leftovers}
          </>
        }
        right={
          <>
            {sweepBar}
            {summary}
            {mismatch}
          </>
        }
      />
    ) : (
      <Stack>
        {sweepBar}
        {summary}
        {grid}
        {mismatch}
        {leftovers}
      </Stack>
    );

  const sheetRow = sheet ? (rowsById.get(sheet.id) ?? null) : null;

  return (
    <Screen
      kind="push"
      title="휴대폰 검사"
      backFallback="/(staff)/(tabs)"
      maxWidth={isTablet && mode === 'locker' ? TABLET_WIDE : undefined}
      refreshing={refreshing}
      onRefresh={onRefresh}
      footer={footer}>
      <Stack>
        <View style={isTablet ? s.topWide : s.top}>
          <Segmented options={MODES} value={mode} onChange={changeMode} style={isTablet ? s.modeWide : undefined} />
          <View style={s.dateRow}>
            <DateStepper value={date} min={shiftDateKey(today, -30)} max={today} onChange={changeDate} />
          </View>
        </View>

        {sameDay ? (
          <PeriodStrip
            periods={data.periods}
            checked={data.checkedPeriods}
            selected={selectedNo}
            nowNo={nowNo}
            bleed={gutter}
            onSelect={changePeriod}
          />
        ) : (
          <Skeleton style={{ height: 36, borderRadius: radius.full }} />
        )}

        {!data ? (
          error ? (
            <ErrorState message={error} onRetry={() => void retry()} />
          ) : (
            <BoardSkeleton />
          )
        ) : error && !fresh ? (
          <ErrorState message={error} onRetry={() => void retry()} />
        ) : (
          // 교시·날짜를 바꾸는 동안엔 이전 보드를 흐리게 두고 누를 수 없게
          <View style={fresh ? undefined : s.stale}>{body}</View>
        )}
      </Stack>

      <DetailSheet
        row={sheetRow}
        open={!!sheet?.open && !!sheetRow}
        onClose={() => setSheet((cur) => (cur ? { ...cur, open: false } : cur))}
        onSave={(row, next) => save(row, next)}
      />
    </Screen>
  );
}

/** 분 → "8분 뒤" · "1시간 5분 뒤" */
function untilText(min: number) {
  if (min < 60) return `${min}분 뒤`;
  const h = Math.floor(min / 60);
  return min % 60 ? `${h}시간 ${min % 60}분 뒤` : `${h}시간 뒤`;
}

// ─── 교시 줄 ─────────────────────────────────────────────────────────

function PeriodStrip({
  periods,
  checked,
  selected,
  nowNo,
  bleed,
  onSelect,
}: {
  periods: PhoneCheckPeriod[];
  checked: number[];
  selected: number | null;
  /** 오늘의 지금 교시 (다른 날은 null) */
  nowNo: number | null;
  bleed: number;
  onSelect: (no: number) => void;
}) {
  const ref = useRef<ScrollView>(null);
  const xs = useRef(new Map<number, number>());

  // 고른 칩이 보이게 — 처음엔 칩이 자리 잡을 때(onLayout), 그다음엔 고를 때마다
  useEffect(() => {
    const x = selected === null ? undefined : xs.current.get(selected);
    if (x !== undefined) ref.current?.scrollTo({ x: Math.max(0, x - space.x10), animated: true });
  }, [selected]);

  const items = [{ no: 0, start: null as string | null }, ...periods];
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -bleed }}
      contentContainerStyle={[s.chipRow, { paddingHorizontal: bleed }]}>
      {items.map(({ no, start }) => {
        const on = no === selected;
        const isChecked = checked.includes(no);
        const isNow = nowNo !== null && no === nowNo;
        const missed = nowNo !== null && no > 0 && no < nowNo && !isChecked;
        return (
          <View
            key={no}
            onLayout={(e) => {
              const x = e.nativeEvent.layout.x;
              xs.current.set(no, x);
              if (on) ref.current?.scrollTo({ x: Math.max(0, x - space.x10), animated: false });
            }}>
            <Chip
              selected={on}
              disabled={nowNo !== null && no > nowNo}
              icon={isChecked ? Check : undefined}
              onPress={() => onSelect(no)}>
              <View style={s.chipLabel}>
                <Text variant="t4-medium" color={on ? 'neutralInverted' : 'neutral'} numberOfLines={1}>
                  {periodLabel(no)}
                </Text>
                {start && (
                  <Text variant="t4-regular" color={on ? 'neutralInverted' : 'neutralSubtle'} tabular>
                    {start}
                  </Text>
                )}
                {isNow && (
                  <Text variant="t2-bold" color="brand">
                    지금
                  </Text>
                )}
                {missed && <View style={s.missDot} />}
              </View>
            </Chip>
          </View>
        );
      })}
    </ScrollView>
  );
}

// ─── 보관함 그리드 ───────────────────────────────────────────────────

type Look = { bg: string; border: string; bw: number; dashed: boolean; fg: FgColor; sub: string | null; a11y: string };

// 웹과 같은 모습 — 회색 보관함 틀 위에 폰이 있어야 할 칸은 흰 타일, 비어 있어야 할 칸은 흐린 자리
const HERE_LOOK = {
  bg: color.bg.layerDefault,
  border: color.stroke.neutralSubtle,
  bw: 1,
  dashed: false,
  fg: 'neutral',
  sub: null,
} as const;
const MISMATCH_LOOK = {
  bg: color.bg.criticalWeak,
  border: color.stroke.criticalSolid,
  bw: 1.5,
  dashed: true,
  fg: 'critical',
} as const;

const LOOK: Record<SlotKind, Look> = {
  todo: { ...HERE_LOOK, a11y: '있어야 함' },
  ok: { ...HERE_LOOK, a11y: '있어야 함, 제출 확인' },
  exempt: {
    bg: color.bg.informativeWeak,
    border: 'transparent',
    bw: 1,
    dashed: false,
    fg: 'informative',
    sub: '면제',
    a11y: '면제',
  },
  missing: { ...MISMATCH_LOOK, sub: '없음', a11y: '다른 칸, 없음' },
  extra: { ...MISMATCH_LOOK, sub: '있음', a11y: '다른 칸, 있음' },
  away: {
    bg: 'transparent',
    border: color.stroke.neutralSubtle,
    bw: 1,
    dashed: false,
    fg: 'neutralSubtle',
    sub: null,
    a11y: '비어 있어야 함',
  },
};

/** 비어 있어야 하는 칸의 짧은 표시 (미입실은 표시 없이 흐리게만) */
const AWAY: Record<PhoneSlotState, { sub: string | null; a11y: string }> = {
  HERE: { sub: null, a11y: '비어 있어야 함' },
  OUTING: { sub: '외출', a11y: '비어 있어야 함, 외출 중' },
  LEFT: { sub: '퇴실', a11y: '비어 있어야 함, 퇴실' },
  NONE: { sub: null, a11y: '비어 있어야 함, 미입실' },
};

function LockerGrid({
  shelves,
  numbered,
  onCell,
}: {
  shelves: LockerSlot[][];
  /** 왼쪽 줄 번호(선반) — 보관함에 없는 학생 묶음은 false */
  numbered: boolean;
  onCell: (studentId: string) => void;
}) {
  const [outer, setOuter] = useState(0);
  const width = Math.max(0, outer - CABINET_PAD * 2);
  // 보관함은 가장 긴 선반 기준, 보관함에 없는 학생 묶음은 몇 명이든 5열
  const cols = numbered ? Math.max(1, ...shelves.map((r) => r.length)) : GROUP;
  const lead = numbered ? ROW_NO_W + GAP : 0;
  const cellW = width > 0 ? Math.floor((width - lead - GAP * (cols - 1)) / cols) : 0;
  const groupGaps = numbered ? Math.floor(Math.max(0, shelves.length - 1) / GROUP) : 0;
  // 폭을 재기 전에도 높이를 잡아 둬서 그려질 때 아래가 밀리지 않게
  const height = shelves.length * CELL_H + Math.max(0, shelves.length - 1) * GAP + groupGaps * GROUP_GAP;

  return (
    <View style={[s.cabinet, { minHeight: height + CABINET_PAD * 2 }]} onLayout={(e) => setOuter(Math.round(e.nativeEvent.layout.width))}>
      {cellW > 0 &&
        shelves.map((shelf, i) => {
          const no = i + 1;
          const strong = no % GROUP === 0;
          return (
            <View
              key={i}
              style={[s.shelf, i > 0 && { marginTop: numbered && i % GROUP === 0 ? GAP + GROUP_GAP : GAP }]}>
              {numbered && (
                <Text
                  variant={strong ? 't2-bold' : 't2-medium'}
                  color={strong ? 'neutral' : 'placeholder'}
                  align="center"
                  tabular
                  aria-hidden
                  maxFontSizeMultiplier={1.2}
                  style={s.rowNo}>
                  {no}
                </Text>
              )}
              {shelf.map((slot, j) =>
                slot.row ? (
                  <LockerCell key={slot.row.studentId} row={slot.row} seat={slot.seat} width={cellW} onPress={onCell} />
                ) : (
                  <View key={`e${j}`} aria-hidden style={[s.cell, s.emptyCell, { width: cellW }]}>
                    {!!slot.seat && (
                      <Text variant="t1-medium" color="disabled" tabular maxFontSizeMultiplier={1.2} style={s.cellSeat}>
                        {slot.seat}
                      </Text>
                    )}
                  </View>
                )
              )}
            </View>
          );
        })}
    </View>
  );
}

const LockerCell = memo(function LockerCell({
  row,
  seat,
  width,
  onPress,
}: {
  row: PhoneCheckRow;
  seat: string;
  width: number;
  onPress: (studentId: string) => void;
}) {
  const kind = slotKind(row);
  const look = LOOK[kind];
  const away = kind === 'away' ? AWAY[row.state] : null;
  const sub = away ? away.sub : look.sub;
  const priorMissing = row.prior === 'NOT_SUBMITTED' && (kind === 'todo' || kind === 'missing');
  const fade = useBgFade(look.bg);
  const label = `${seat ? `${seat}번 ` : ''}${row.name}, ${away ? away.a11y : look.a11y}${
    priorMissing ? ', 지난 교시 미제출' : ''
  }`;
  return (
    <Press
      onPress={() => onPress(row.studentId)}
      scale={0.97}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: isMismatch(kind) }}
      style={[
        s.cell,
        {
          width,
          backgroundColor: look.bg,
          borderColor: look.border,
          borderWidth: look.bw,
          borderStyle: look.dashed ? 'dashed' : 'solid',
        },
      ]}>
      {fade}
      {priorMissing && <View style={s.priorBar} />}
      {!!seat && (
        <Text
          variant="t1-medium"
          color="neutralSubtle"
          tabular
          maxFontSizeMultiplier={1.2}
          style={[s.cellSeat, priorMissing && s.cellSeatShifted]}>
          {seat}
        </Text>
      )}
      {kind === 'ok' && (
        <View style={s.cellCheck}>
          <Check color={color.fg.positive} size={12} strokeWidth={3} />
        </View>
      )}
      <Text
        variant={width >= 44 ? (away ? 't3-medium' : 't3-bold') : away ? 't2-medium' : 't2-bold'}
        color={look.fg}
        numberOfLines={1}
        maxFontSizeMultiplier={1.2}
        style={s.cellName}>
        {row.name}
      </Text>
      {sub && (
        <Text variant="t1-bold" color={look.fg} maxFontSizeMultiplier={1.2}>
          {sub}
        </Text>
      )}
    </Press>
  );
});

/** 배경색이 바뀌면 이전 색을 덮었다가 서서히 걷어 낸다 — 상태 바뀔 때 색 전환 */
function useBgFade(bg: string) {
  const [shown, setShown] = useState(bg);
  const [from, setFrom] = useState<{ bg: string; v: Animated.Value } | null>(null);
  if (shown !== bg) {
    setShown(bg);
    setFrom({ bg: shown, v: new Animated.Value(1) });
  }
  useEffect(() => {
    if (!from) return;
    const anim = Animated.timing(from.v, { toValue: 0, duration: duration.d4, useNativeDriver: true });
    anim.start(({ finished }) => finished && setFrom(null));
    return () => anim.stop();
  }, [from]);
  return from ? (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: from.bg, opacity: from.v }]} />
  ) : null;
}

function Legend() {
  const items: { label: string; swatch: object }[] = [
    { label: '있어야 함', swatch: { backgroundColor: color.bg.layerDefault, borderColor: color.stroke.neutralWeak } },
    { label: '비어 있어야 함', swatch: { backgroundColor: color.bg.neutralWeak, borderColor: color.stroke.neutralSubtle } },
    {
      label: '다른 칸',
      swatch: {
        backgroundColor: color.bg.criticalWeak,
        borderColor: color.stroke.criticalSolid,
        borderStyle: 'dashed',
        borderWidth: 1.5,
      },
    },
    { label: '면제', swatch: { backgroundColor: color.bg.informativeWeak } },
  ];
  return (
    <View style={s.legend}>
      {items.map((l) => (
        <View key={l.label} style={s.legendItem}>
          <View style={[s.swatch, l.swatch]} />
          <Text variant="t3-regular" color="neutralMuted">
            {l.label}
          </Text>
        </View>
      ))}
      <View style={s.legendItem}>
        <View style={s.legendBar} />
        <Text variant="t3-regular" color="neutralMuted">
          지난 교시 미제출
        </Text>
      </View>
    </View>
  );
}

// ─── 다른 칸 목록 ────────────────────────────────────────────────────

function MismatchCard({
  rows,
  onNote,
  onExempt,
}: {
  rows: PhoneCheckRow[];
  onNote: (id: string, note: string | null) => void;
  onExempt: (id: string) => void;
}) {
  return (
    <Section
      title={
        <View style={s.titleRow}>
          <Text variant="t6-bold">다른 칸</Text>
          <Text variant="t6-bold" color={rows.length ? 'critical' : 'neutralSubtle'} tabular>
            {rows.length}
          </Text>
        </View>
      }>
      {rows.length === 0 ? (
        <Text variant="t4-regular" color="neutralSubtle">
          다른 칸이 없어요
        </Text>
      ) : (
        <Stack gap={space.x4}>
          {rows.map((r) => (
            // 사유가 바뀌면(다른 직원 저장 포함) 입력칸을 새로 채운다
            <MismatchItem key={`${r.studentId}:${r.record?.note ?? ''}`} row={r} onNote={onNote} onExempt={onExempt} />
          ))}
        </Stack>
      )}
    </Section>
  );
}

function MismatchItem({
  row,
  onNote,
  onExempt,
}: {
  row: PhoneCheckRow;
  onNote: (id: string, note: string | null) => void;
  onExempt: (id: string) => void;
}) {
  const kind = slotKind(row);
  const [note, setNote] = useState(row.record?.note ?? '');
  const seat = row.seat?.trim();
  const commit = () => {
    const t = note.trim();
    if (t !== (row.record?.note ?? '')) onNote(row.studentId, t || null);
  };
  return (
    <View style={{ gap: space.x2 }}>
      <View style={{ gap: space.x0_5 }}>
        <Text variant="t5-bold" numberOfLines={1}>
          {seat ? `${seat}번 ${row.name}` : row.name}
        </Text>
        <Text variant="t4-regular" color="critical">
          {mismatchText(row, kind)}
        </Text>
      </View>
      {kind === 'missing' && (
        <View style={s.noteRow}>
          <View style={{ flex: 1 }}>
            <TextField
              value={note}
              onChangeText={setNote}
              onBlur={commit}
              placeholder="미제출 사유"
              maxLength={200}
              returnKeyType="done"
              accessibilityLabel={`${row.name} 미제출 사유`}
            />
          </View>
          <Button variant="gray" onPress={() => onExempt(row.studentId)} accessibilityLabel={`${row.name} 면제`}>
            면제
          </Button>
        </View>
      )}
    </View>
  );
}

// ─── 목록 보기 ───────────────────────────────────────────────────────

type Filter = 'all' | ListStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'todo', label: '확인 전' },
  { value: 'SUBMITTED', label: '제출' },
  { value: 'NOT_SUBMITTED', label: '미제출' },
  { value: 'EXEMPT', label: '면제' },
  { value: 'away', label: '자리 비움' },
];

const KIND_TONE: Record<SlotKind, Tone> = {
  todo: 'warn',
  ok: 'ok',
  exempt: 'info',
  missing: 'bad',
  extra: 'bad',
  away: 'gray',
};

function ListView({
  rows,
  bleed,
  onToggle,
  onOpen,
}: {
  rows: PhoneCheckRow[];
  bleed: number;
  onToggle: (id: string, status: PhoneCheckStatus) => void;
  onOpen: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const counts = useMemo(() => {
    const c: Record<Filter, number> = {
      all: rows.length,
      todo: 0,
      SUBMITTED: 0,
      NOT_SUBMITTED: 0,
      EXEMPT: 0,
      away: 0,
    };
    for (const r of rows) c[listStatus(r)] += 1;
    return c;
  }, [rows]);

  const visible = useMemo(
    () => rows.filter((r) => matchesStudent(r, query) && (filter === 'all' || listStatus(r) === filter)),
    [rows, query, filter]
  );

  return (
    <>
      <TextField
        value={query}
        onChangeText={setQuery}
        placeholder="이름·좌석으로 찾기"
        autoCorrect={false}
        autoCapitalize="none"
        accessibilityLabel="학생 검색"
        prefix={
          <View style={{ justifyContent: 'center' }}>
            <Search color={color.fg.neutralSubtle} size={20} strokeWidth={2.2} />
          </View>
        }
        suffix={
          query ? (
            <Press
              onPress={() => setQuery('')}
              scale={0}
              hitSlop={8}
              accessibilityLabel="검색어 지우기"
              style={s.clear}>
              <X color={color.fg.neutralInverted} size={12} strokeWidth={3} />
            </Press>
          ) : undefined
        }
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -bleed }}
        contentContainerStyle={[s.chipRow, { paddingHorizontal: bleed }]}>
        {FILTERS.map((f) => (
          <Chip key={f.value} selected={filter === f.value} onPress={() => setFilter(f.value)}>
            {`${f.label} ${counts[f.value]}`}
          </Chip>
        ))}
      </ScrollView>

      <View>
        <GroupLabel trailing="이름을 누르면 사유까지 적을 수 있어요">좌석순</GroupLabel>
        {visible.length === 0 ? (
          <Section>
            <EmptyState
              icon={SearchX}
              title={rows.length === 0 ? '자습실 학생이 없어요' : '조건에 맞는 학생이 없어요'}
              description={rows.length === 0 ? undefined : '검색어나 필터를 바꿔 보세요.'}
            />
          </Section>
        ) : (
          <Section flush>
            {visible.map((r) => (
              <PhoneRow key={r.studentId} row={r} onToggle={onToggle} onOpen={onOpen} />
            ))}
          </Section>
        )}
      </View>
    </>
  );
}

/** 목록 행 둘째 줄 */
function rowLine(r: PhoneCheckRow) {
  if (r.record?.status === 'NOT_SUBMITTED') return r.record.note || '사유 추가';
  if (r.checkedIn) {
    if (r.record) return `${r.checkInAt ?? ''} 입실`.trim();
    const hint = r.prior === 'EXEMPT' ? '앞 교시 면제' : r.prior === 'NOT_SUBMITTED' ? '지난 교시 미제출' : '확인 전';
    return `${r.checkInAt ? `${r.checkInAt} 입실 · ` : ''}${hint}`;
  }
  return r.record ? stateText(r) : r.grade;
}

/** 기록 없는 비대상 학생 — 버튼 대신 지금 어디 있는지 */
function awayText(r: PhoneCheckRow) {
  if (r.state === 'OUTING') return '외출 중';
  if (r.state === 'LEFT') return r.checkOutAt ? `${r.checkOutAt} 퇴실` : '퇴실';
  return '미입실';
}

const PhoneRow = memo(function PhoneRow({
  row,
  onToggle,
  onOpen,
}: {
  row: PhoneCheckRow;
  onToggle: (id: string, s: PhoneCheckStatus) => void;
  onOpen: (id: string) => void;
}) {
  const tone = TONE_SOFT[KIND_TONE[slotKind(row)]];
  const st = row.record?.status;
  return (
    <View style={s.row}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Press
          onPress={() => onOpen(row.studentId)}
          scale={0}
          pressedBg
          style={s.rowMain}
          accessibilityRole="button"
          accessibilityLabel={`${row.name} 검사 상태 자세히`}>
          <View style={[s.tile, { backgroundColor: tone.bg }]}>
            <Text variant={row.seat && row.seat.length > 2 ? 't3-bold' : 't5-bold'} color={tone.fg} tabular>
              {row.seat?.trim() || '–'}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: space.x0_5 }}>
            <Text variant="t5-medium" numberOfLines={1}>
              {row.name}
            </Text>
            <Text
              variant="t3-regular"
              color={st === 'NOT_SUBMITTED' && row.record?.note ? 'critical' : 'neutralSubtle'}
              numberOfLines={1}
              tabular>
              {rowLine(row)}
            </Text>
          </View>
        </Press>
      </View>
      {row.checkedIn || row.record ? (
        <View style={s.toggles}>
          {TOGGLES.map((t) => {
            const on = st === t;
            const c = TONE_SOFT[META[t].tone];
            return (
              <Press
                key={t}
                onPress={() => onToggle(row.studentId, t)}
                scale={0.94}
                accessibilityRole="button"
                accessibilityLabel={`${row.name} ${META[t].label}`}
                accessibilityState={{ selected: on }}
                style={[
                  s.toggle,
                  on
                    ? { backgroundColor: c.bg, borderColor: c.fg }
                    : { backgroundColor: color.bg.layerDefault, borderColor: color.stroke.neutralWeak },
                ]}>
                {t === 'EXEMPT' && on ? (
                  <ShieldCheck color={c.fg} size={16} strokeWidth={2.4} />
                ) : (
                  <Text
                    variant="t3-bold"
                    color={on ? c.fg : 'neutralSubtle'}
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.2}>
                    {META[t].label}
                  </Text>
                )}
              </Press>
            );
          })}
        </View>
      ) : (
        <Text variant="t3-medium" color="placeholder" tabular style={s.awayText}>
          {awayText(row)}
        </Text>
      )}
    </View>
  );
});

// ─── 상세 시트 (검사 중이 아닐 때 칸·이름을 누르면) ─────────────────────

function DetailSheet({
  row,
  open,
  onClose,
  onSave,
}: {
  row: PhoneCheckRow | null;
  open: boolean;
  onClose: () => void;
  onSave: (row: PhoneCheckRow, next: PhoneCheckRecord) => Promise<boolean>;
}) {
  const [status, setStatus] = useState<PhoneCheckStatus | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null);

  useSheetSession(open, row?.studentId ?? null, () => {
    // 기록이 없으면 자리에 있는 학생은 제출(앞 교시 면제면 면제)을 미리 골라 둔다
    setStatus(row?.record?.status ?? (row?.checkedIn ? (row.prior === 'EXEMPT' ? 'EXEMPT' : 'SUBMITTED') : null));
    setNote(row?.record?.note ?? '');
  });

  const run = async (kind: 'save' | 'clear', next: PhoneCheckRecord, done: string) => {
    if (!row || busy) return;
    setBusy(kind);
    const ok = await onSave(row, next);
    setBusy(null);
    if (!ok) return;
    toast(done, 'success');
    onClose();
  };

  const seat = row?.seat?.trim();
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={row?.name}
      description={row ? `${seat ? `${seat}번 · ` : ''}${stateText(row)}` : undefined}
      footer={
        <>
          <FooterSlot>
            <Button variant="gray" block onPress={onClose} disabled={!!busy}>
              취소
            </Button>
          </FooterSlot>
          <FooterSlot>
            <Button
              block
              loading={busy === 'save'}
              disabled={!status || busy === 'clear'}
              onPress={() =>
                status &&
                void run(
                  'save',
                  { status, note: status === 'NOT_SUBMITTED' ? note.trim() || null : null },
                  '검사 상태를 저장했어요'
                )
              }>
              저장
            </Button>
          </FooterSlot>
        </>
      }>
      <Text variant="t5-medium">검사 상태</Text>
      <ChipGroup>
        {ALL.map((st) => (
          <Chip key={st} size="lg" selected={status === st} onPress={() => setStatus(st)}>
            {META[st].label}
          </Chip>
        ))}
      </ChipGroup>
      {status === 'NOT_SUBMITTED' && (
        <View style={{ paddingTop: space.x2 }}>
          <TextField
            label="미제출 사유"
            indicator="선택"
            value={note}
            onChangeText={setNote}
            placeholder="예: 공기계 제출, 집에 두고 옴"
            maxLength={200}
          />
        </View>
      )}
      {row?.record && (
        <View style={{ alignItems: 'flex-start', paddingTop: space.x2 }}>
          <Button
            variant="ghost"
            size="sm"
            icon={RotateCcw}
            loading={busy === 'clear'}
            disabled={busy === 'save'}
            onPress={() => void run('clear', null, '기록을 지웠어요')}>
            기록 지우기
          </Button>
        </View>
      )}
    </BottomSheet>
  );
}

function BoardSkeleton() {
  return (
    <Stack>
      <Skeleton style={{ height: 164, borderRadius: radius.r5 }} />
      <View style={s.skelCard}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map((r) => (
          <View key={r} style={{ flexDirection: 'row', gap: GAP, marginTop: r ? GAP : 0 }}>
            {[0, 1, 2, 3, 4].map((c) => (
              <Skeleton key={c} style={{ flex: 1, height: CELL_H, borderRadius: radius.r2 }} />
            ))}
          </View>
        ))}
      </View>
    </Stack>
  );
}

const s = StyleSheet.create({
  top: { gap: space.x2 },
  topWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.x4 },
  modeWide: { width: 280 },
  dateRow: { alignItems: 'center' },
  chipRow: { gap: space.x2 },
  chipLabel: { flexDirection: 'row', alignItems: 'center', gap: space.x1 },
  missDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.fg.warning },
  stale: { opacity: 0.5, pointerEvents: 'none' },
  summaryNote: { marginTop: space.x3 },
  ctaLabel: { flexDirection: 'row', alignItems: 'baseline', gap: space.x2 },
  sweepBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    paddingVertical: space.x3,
    paddingLeft: space.x4,
    paddingRight: space.x3,
    borderRadius: radius.r4,
    backgroundColor: color.bg.brandWeak,
  },
  // 검사 중 — 보관함 카드 테두리 강조 (안쪽 그림자라 칸 폭이 바뀌지 않는다)
  sweepRing: { boxShadow: `inset 0 0 0 2px ${color.stroke.brandSolid}` },
  shelf: { flexDirection: 'row', alignItems: 'center', gap: GAP },
  rowNo: { width: ROW_NO_W },
  cell: {
    height: CELL_H,
    borderRadius: radius.r2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: space.x2_5,
    paddingHorizontal: space.x1,
    overflow: 'hidden',
  },
  emptyCell: { borderWidth: 1, borderStyle: 'dashed', borderColor: color.stroke.neutralWeak },
  cellSeat: { position: 'absolute', top: 3, left: 5 },
  cellSeatShifted: { left: 10 }, // 지난 교시 미제출 막대와 겹치지 않게
  cabinet: { backgroundColor: color.bg.neutralWeak, borderRadius: radius.r4, padding: CABINET_PAD },
  cellCheck: { position: 'absolute', top: 4, right: 4 },
  cellName: { maxWidth: '100%' },
  priorBar: {
    position: 'absolute',
    left: 3,
    top: space.x1_5,
    bottom: space.x1_5,
    width: 3,
    borderRadius: radius.full,
    backgroundColor: color.bg.criticalSolid,
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.x3, rowGap: space.x2, marginTop: space.x4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: space.x1_5 },
  swatch: { width: 16, height: 12, borderRadius: radius.r1, borderWidth: 1, borderColor: 'transparent' },
  legendBar: { width: 3, height: 12, borderRadius: radius.full, backgroundColor: color.bg.criticalSolid },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.x1_5 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: space.x2 },
  clear: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: color.palette.gray600,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x2,
    marginHorizontal: space.x2,
    paddingRight: space.x3,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.x3,
    paddingHorizontal: space.x3,
    paddingVertical: space.x2_5,
    borderRadius: radius.r4,
  },
  tile: { width: 44, height: 44, borderRadius: radius.r3, alignItems: 'center', justifyContent: 'center' },
  toggles: { flexDirection: 'row', gap: space.x1_5 },
  toggle: {
    width: 50,
    height: 44,
    borderRadius: radius.r2_5,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  awayText: { paddingRight: space.x1 },
  skelCard: { backgroundColor: color.bg.layerDefault, borderRadius: radius.r5, padding: space.x5 },
});
