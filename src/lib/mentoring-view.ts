// 멘토링 웹 화면(기록 목록 · 시간 관리)의 계산 — 밀린 기록 판정, 보기 칩, 기본 순서, 멘토별 시간 집계. 순수 함수.

import { kstDateKey } from "@/lib/vocab-plan";

const HHMM = /^(\d{1,2}):(\d{2})$/;
const DAY_MIN = 24 * 60;

type Timed = { scheduledAt: Date | string; scheduledTimeStart?: string | null };

// ─── 예정 시각 ────────────────────────────────────────────────────────

/**
 * 예정 날짜(KST)와 시작 시각(그날 0시부터 분).
 * 직원 앱(mobile-staff-mentoring.ts 의 mentoringTiming)과 같은 규칙 — scheduledTimeStart 가 있으면 그 시각, 없으면 scheduledAt 의 시각.
 * 날짜만 저장된 건(UTC 자정 · KST 자정)은 시각을 모르므로 null.
 */
export function mentoringTiming(m: Timed): { dateKey: string; startMin: number | null } {
  const at = new Date(m.scheduledAt);
  const dateKey = kstDateKey(at);
  const hm = HHMM.exec(m.scheduledTimeStart?.trim() ?? "");
  if (hm) return { dateKey, startMin: Number(hm[1]) * 60 + Number(hm[2]) };
  const utcHour = at.getUTCHours();
  const dateOnly = at.getTime() % 3_600_000 === 0 && (utcHour === 0 || utcHour === 15);
  return { dateKey, startMin: dateOnly ? null : (utcHour * 60 + at.getUTCMinutes() + 9 * 60) % DAY_MIN };
}

/** 예정 시각이 지났는가. 시각 없이 날짜만 있는 건은 그날이 끝나야 지난 것으로 본다(그날 안에는 아직 할 일) */
export function isMentoringDue(m: Timed, now: Date): boolean {
  const { dateKey, startMin } = mentoringTiming(m);
  return Date.parse(`${dateKey}T00:00:00+09:00`) + (startMin ?? DAY_MIN) * 60_000 <= now.getTime();
}

// ─── 기록 목록 ────────────────────────────────────────────────────────

export const MENTORING_VIEWS = ["all", "today", "overdue", "upcoming", "done"] as const;
export type MentoringView = (typeof MENTORING_VIEWS)[number];

/**
 * 보기 칩별 해당 여부.
 * 밀린 기록(overdue) = 예정 시각이 지났는데 상태가 아직 예정(SCHEDULED). 예정(upcoming)은 아직 시각이 안 지난 예정 건만.
 */
export function mentoringViews(m: Timed & { status: string }, now: Date): Record<MentoringView, boolean> {
  const scheduled = m.status === "SCHEDULED";
  const due = isMentoringDue(m, now);
  return {
    all: true,
    today: kstDateKey(new Date(m.scheduledAt)) === kstDateKey(now),
    overdue: scheduled && due,
    upcoming: scheduled && !due,
    done: m.status === "COMPLETED",
  };
}

/** 기본 순서 — 날짜는 최근부터(dateDir "asc" 면 가까운 날부터), 같은 날 안에서는 이른 시각부터. 시각 없는 건은 그날 맨 뒤 */
export function sortBySchedule<T extends Timed>(rows: T[], dateDir: "desc" | "asc" = "desc"): T[] {
  const sign = dateDir === "asc" ? 1 : -1;
  return rows
    .map((row) => ({ row, ...mentoringTiming(row) }))
    .sort((a, b) =>
      a.dateKey !== b.dateKey
        ? (a.dateKey < b.dateKey ? -1 : 1) * sign
        : (a.startMin ?? DAY_MIN) - (b.startMin ?? DAY_MIN),
    )
    .map((x) => x.row);
}

// ─── 시간 관리 ────────────────────────────────────────────────────────

/** min: 실제 진행 분(시작·종료가 없으면 null). upcoming: 아직 하지 않은 예정 건 */
type TimeRow = { min: number | null; upcoming: boolean };
export type TimeState = "ok" | "short" | "unrecorded" | "upcoming";

/** 진행 시간 상태 — 시간이 적혀 있으면 길이로 보고, 없으면 아직 예정 건인지 미기록인지 가른다 */
export function timeState(r: TimeRow, shortMin: number): TimeState {
  if (r.min != null) return r.min < shortMin ? "short" : "ok";
  return r.upcoming ? "upcoming" : "unrecorded";
}

export function summarizeTime(rows: TimeRow[], shortMin: number) {
  const n = { ok: 0, short: 0, unrecorded: 0, upcoming: 0 };
  let totalMin = 0;
  for (const r of rows) {
    n[timeState(r, shortMin)]++;
    totalMin += r.min ?? 0;
  }
  const recorded = n.ok + n.short;
  return {
    count: rows.length,
    totalMin,
    /** 시간이 적힌 건만의 평균 */
    avgMin: recorded ? Math.round(totalMin / recorded) : null,
    short: n.short,
    unrecorded: n.unrecorded,
    upcoming: n.upcoming,
  };
}

/** 멘토별 집계 — 이름순 */
export function summarizeTimeByMentor<T extends TimeRow & { mentorId: string; mentorName: string }>(
  rows: T[],
  shortMin: number,
) {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const group = groups.get(r.mentorId);
    if (group) group.push(r);
    else groups.set(r.mentorId, [r]);
  }
  return [...groups.values()]
    .map((g) => ({ mentorId: g[0].mentorId, mentorName: g[0].mentorName, ...summarizeTime(g, shortMin) }))
    .sort((a, b) => a.mentorName.localeCompare(b.mentorName, "ko"));
}
