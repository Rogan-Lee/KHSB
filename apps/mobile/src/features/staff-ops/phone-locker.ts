// 휴대폰 보관함 — 칸 판정·배치. 서버 src/lib/phone-locker.ts 와 같은 규칙을 옮겨 둔다
// (앱은 루트 src 를 가져올 수 없다). 규칙을 바꾸면 두 곳을 같이 고친다. 순수 함수만.

import type {
  PhoneCheckPeriod,
  PhoneCheckRecord,
  PhoneCheckRow,
  PhoneCheckStatus,
} from '@/lib/api/staff-ops';

/**
 * 칸 하나의 모습.
 *  todo    폰이 있어야 하는데 아직 기록 없음 (검사 대상)
 *  ok      제출 확인됨
 *  exempt  면제 (기록 또는 앞 교시 면제를 이어 받음)
 *  missing 다른 칸 — 있어야 하는데 없음 (미제출)
 *  away    비어 있어야 함 (미입실·외출·퇴실)
 *  extra   다른 칸 — 비어 있어야 하는데 폰이 있음
 */
export type SlotKind = 'todo' | 'ok' | 'exempt' | 'missing' | 'away' | 'extra';

type SlotRow = Pick<PhoneCheckRow, 'checkedIn' | 'record' | 'prior'>;

export function slotKind(r: SlotRow): SlotKind {
  const st = r.record?.status;
  if (!r.checkedIn) return st === 'SUBMITTED' ? 'extra' : 'away';
  if (st === 'NOT_SUBMITTED') return 'missing';
  if (st === 'EXEMPT' || (!st && r.prior === 'EXEMPT')) return 'exempt';
  if (st === 'SUBMITTED') return 'ok';
  return 'todo';
}

/** 다른 칸(실제와 기록이 다른 칸)인지 */
export const isMismatch = (k: SlotKind) => k === 'missing' || k === 'extra';

/** 검사 완료 때 기록할 학생 — 자리에 있는데 기록이 없는 학생. 앞 교시에 면제였으면 면제를 이어 간다. */
export function completionTargets(rows: (SlotRow & { studentId: string })[]) {
  const submitted: string[] = [];
  const exempt: string[] = [];
  for (const r of rows) {
    if (!r.checkedIn || r.record) continue;
    (r.prior === 'EXEMPT' ? exempt : submitted).push(r.studentId);
  }
  return { submitted, exempt };
}

/**
 * 검사 모드에서 칸을 눌렀을 때 남길 기록 (null = 기록 지우기).
 *  - 있어야 할 칸(todo·ok·exempt) → 미제출, 비어 있어야 할 칸(away) → 제출 = 다른 칸으로 표시
 *  - 다른 칸 → 이번 검사에서 처음 누르기 전 기록(before)으로 되돌림.
 *    before 가 없으면(검사 전부터 다른 칸) missing → 제출, extra → 지우기.
 * 호출 측은 다른 칸이 아닌 칸을 처음 누를 때만 before 에 그때 기록을 남긴다.
 */
export function sweepTap(kind: SlotKind, before: PhoneCheckRecord | undefined): PhoneCheckRecord {
  if (isMismatch(kind)) {
    if (before !== undefined) return before;
    return kind === 'missing' ? { status: 'SUBMITTED', note: null } : null;
  }
  return { status: kind === 'away' ? 'SUBMITTED' : 'NOT_SUBMITTED', note: null };
}

/** 보관함 칸 — row 가 없으면 빈 칸(seat '' = 좌석 번호 없는 칸) */
export type LockerSlot = { seat: string; row: PhoneCheckRow | null };

/** 배치표에 학생을 앉힌다. 배치에 없는 학생(좌석 없음·배치에 없는 좌석·같은 좌석 둘째)은 leftovers */
export function lockerLayout(locker: (number | null)[][], rows: PhoneCheckRow[]) {
  const bySeat = new Map<string, PhoneCheckRow>();
  for (const r of rows) {
    const seat = r.seat?.trim();
    if (seat && !bySeat.has(seat)) bySeat.set(seat, r);
  }
  const placed = new Set<string>();
  const shelves: LockerSlot[][] = locker.map((line) =>
    line.map((n) => {
      if (n === null) return { seat: '', row: null };
      const row = bySeat.get(String(n)) ?? null;
      if (row) placed.add(row.studentId);
      return { seat: String(n), row };
    })
  );
  return { shelves, leftovers: rows.filter((r) => !placed.has(r.studentId)) };
}

/** 0 → "입실", n → "n교시" */
export const periodLabel = (p: number) => (p === 0 ? '입실' : `${p}교시`);

/** 지금 검사할 교시 — 시작한 교시 중 가장 늦은 것, 첫 교시 전이면 0 (서버 currentPeriodNo 와 같음) */
export function currentPeriodNo(periods: PhoneCheckPeriod[], hhmm: string) {
  let no = 0;
  for (const p of periods) if (p.start <= hhmm) no = p.no;
  return no;
}

const KST_MS = 9 * 60 * 60 * 1000;

/** ms → KST "HH:MM" */
export const kstHHMM = (ms: number) => new Date(ms + KST_MS).toISOString().slice(11, 16);

/** ISO → "오후 6:52" (KST) */
export function clockLabel(iso: string) {
  const [h, m] = kstHHMM(Date.parse(iso)).split(':').map(Number);
  return `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${String(m).padStart(2, '0')}`;
}

/** "HH:MM" 두 개 사이 분 (b - a) */
export function minutesBetween(a: string, b: string) {
  const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return toMin(b) - toMin(a);
}

/** 학생이 기준 시각에 어디 있었는지 — "18:02 입실 · 자리에 있음" */
export function stateText(r: PhoneCheckRow) {
  if (r.state === 'HERE') return `${r.checkInAt ?? ''} 입실 · 자리에 있음`.trim();
  if (r.state === 'OUTING') return '외출 중';
  if (r.state === 'LEFT') return r.checkOutAt ? `${r.checkOutAt} 퇴실` : '퇴실';
  return '미입실';
}

/** 다른 칸이 왜 다른지 */
export function mismatchText(r: PhoneCheckRow, kind: SlotKind) {
  if (kind === 'missing') return '있어야 하는데 없음';
  if (r.state === 'OUTING') return '외출 중인데 폰이 있음';
  if (r.state === 'LEFT') return '퇴실했는데 폰이 있음';
  return '입실 기록이 없는데 폰이 있음';
}

/** 목록 보기 상태 — 기록이 우선, 없으면 자리에 있으면 확인 전(앞 교시 면제는 면제), 아니면 자리 비움 */
export type ListStatus = 'todo' | 'away' | Exclude<PhoneCheckStatus, 'ABSENT'>;
export function listStatus(r: PhoneCheckRow): ListStatus {
  if (r.record) return r.record.status === 'ABSENT' ? 'away' : r.record.status;
  if (!r.checkedIn) return 'away';
  return r.prior === 'EXEMPT' ? 'EXEMPT' : 'todo';
}
