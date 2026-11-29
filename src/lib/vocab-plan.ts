// 영단어 진도 계획 — 예정일은 저장하지 않고 여기서 그때그때 계산한다 (DB 없음, 순수 함수).
//
//   수업일(학생) = 시작일부터 [수업 요일] − [학원 휴무일] − [승인된 사유 연기일]
//   Day k 예정일 = 수업일[k − startDay]
//   주간 점검 j (Day 5j-4~5j) 예정일 = Day 5j 예정일 (같은 날, 일일 시험 다음)
//
// 사유 연기는 "그 학생만의 휴무일"이라 그날부터 이후 일정이 한 수업일씩 밀린다.
// 상태(예정·오늘·밀림·통과·재시험)는 계획과 응시 기록을 비교해서 낸다.
// DB 를 읽는 쪽은 src/lib/vocab-plan-core.ts.

export type DateKey = string; // "YYYY-MM-DD" (KST 달력)
export type WeekdayRule = { from: DateKey; days: number[] }; // days: 0=일 … 6=토
export type PlanKind = "DAILY" | "WEEKLY";

export const WEEKLY_SPAN = 5;
const KST_MS = 9 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// 수업 요일이 하나도 없는 규칙이 끝없이 돌지 않게 — 10년이면 어떤 단어장도 끝난다
const MAX_SCAN_DAYS = 3660;

// ─── 날짜 ─────────────────────────────────────────────────────────────

export function isDateKey(v: unknown): v is DateKey {
  return typeof v === "string" && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
}

/** @db.Date 값(UTC 자정) → "YYYY-MM-DD" */
export function dateKeyOf(d: Date): DateKey {
  return d.toISOString().slice(0, 10);
}

/** 시각 → KST 달력 날짜 */
export function kstDateKey(t: Date): DateKey {
  return new Date(t.getTime() + KST_MS).toISOString().slice(0, 10);
}

/** "YYYY-MM-DD" → @db.Date 저장용 Date (UTC 자정) */
export function dateFromKey(d: DateKey): Date {
  return new Date(`${d}T00:00:00Z`);
}

export function addDays(d: DateKey, n: number): DateKey {
  return new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

export function daysBetween(from: DateKey, to: DateKey): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function dayOfWeek(d: DateKey): number {
  return new Date(`${d}T00:00:00Z`).getUTCDay();
}

/** 기간(양 끝 포함)들을 날짜 집합으로 */
export function expandRanges(ranges: { from: DateKey; to: DateKey }[]): Set<DateKey> {
  const out = new Set<DateKey>();
  for (const r of ranges) {
    for (let d = r.from, i = 0; d <= r.to && i < MAX_SCAN_DAYS; d = addDays(d, 1), i++) out.add(d);
  }
  return out;
}

// ─── 수업 요일 규칙 ─────────────────────────────────────────────────────

export const DEFAULT_WEEKDAY_RULES: WeekdayRule[] = [{ from: "2000-01-01", days: [1, 2, 3, 4, 5] }];

/** DB Json → 규칙 배열 (from 오름차순). 형식이 틀리면 null. */
export function parseWeekdayRules(json: unknown): WeekdayRule[] | null {
  if (!Array.isArray(json) || json.length === 0) return null;
  const rules: WeekdayRule[] = [];
  for (const r of json) {
    if (!r || typeof r !== "object") return null;
    const { from, days } = r as { from?: unknown; days?: unknown };
    if (!isDateKey(from) || !Array.isArray(days)) return null;
    const clean = [...new Set(days.filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
    rules.push({ from, days: clean });
  }
  return rules.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
}

/** date 에 적용되는 수업 요일 — from ≤ date 인 마지막 규칙 (없으면 첫 규칙) */
export function weekdaysOn(rules: WeekdayRule[], date: DateKey): number[] {
  let days = rules[0]?.days ?? [];
  for (const r of rules) if (r.from <= date) days = r.days;
  return days;
}

/**
 * 오늘부터 요일을 바꾼다 — 지난 일정은 그대로 두고 effectiveFrom 이후만 새 요일.
 * 같은 날 이후에 잡혀 있던 규칙은 덮어쓴다.
 */
export function withWeekdaysFrom(rules: WeekdayRule[], effectiveFrom: DateKey, days: number[]): WeekdayRule[] {
  const kept = rules.filter((r) => r.from < effectiveFrom);
  return [...kept, { from: effectiveFrom, days: [...new Set(days)].sort() }];
}

// ─── 계획 ─────────────────────────────────────────────────────────────

export type PlanConfig = {
  startDate: DateKey;
  startDay: number;
  totalDays: number;
  weekdayRules: WeekdayRule[];
  closed: ReadonlySet<DateKey>;
  deferred: ReadonlySet<DateKey>;
};

export function isClassDay(cfg: Pick<PlanConfig, "weekdayRules" | "closed" | "deferred">, date: DateKey): boolean {
  return (
    weekdaysOn(cfg.weekdayRules, date).includes(dayOfWeek(date)) &&
    !cfg.closed.has(date) &&
    !cfg.deferred.has(date)
  );
}

/** Day startDay..totalDays 의 예정일 */
export function scheduleDays(cfg: PlanConfig): { day: number; dueDate: DateKey }[] {
  const out: { day: number; dueDate: DateKey }[] = [];
  let day = Math.max(1, cfg.startDay);
  for (let d = cfg.startDate, i = 0; day <= cfg.totalDays && i < MAX_SCAN_DAYS; d = addDays(d, 1), i++) {
    if (isClassDay(cfg, d)) out.push({ day: day++, dueDate: d });
  }
  return out;
}

export type PlanItem = { kind: PlanKind; dayFrom: number; dayTo: number; dueDate: DateKey };

export const itemKey = (kind: PlanKind, dayFrom: number) => `${kind}:${dayFrom}`;

/** 일일 시험 + 주간 점검, 예정일 → 일일 먼저 → Day 순 */
export function planItems(cfg: PlanConfig): PlanItem[] {
  const days = scheduleDays(cfg);
  const items: PlanItem[] = days.map((d) => ({ kind: "DAILY", dayFrom: d.day, dayTo: d.day, dueDate: d.dueDate }));
  for (const d of days) {
    if (d.day % WEEKLY_SPAN === 0) {
      items.push({ kind: "WEEKLY", dayFrom: d.day - WEEKLY_SPAN + 1, dayTo: d.day, dueDate: d.dueDate });
    }
  }
  return items.sort(compareItems);
}

function compareItems(a: PlanItem, b: PlanItem): number {
  if (a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
  if (a.kind !== b.kind) return a.kind === "DAILY" ? -1 : 1;
  return a.dayFrom - b.dayFrom;
}

// ─── 응시 기록과 비교 ───────────────────────────────────────────────────

export type AttemptLite = {
  id: string;
  kind: "DAILY" | "WEEKLY" | "EXTRA";
  dayFrom: number | null;
  status: "ASSIGNED" | "IN_PROGRESS" | "SUBMITTED" | "EXPIRED";
  score: number | null;
  submittedAt: Date | null;
  /** 시작할 때의 예정일 스냅샷 */
  dueDate: DateKey | null;
  round: number;
  retakeOfAttemptId: string | null;
};

export type ItemStatus = "upcoming" | "today" | "overdue" | "passed" | "retake";

export type ItemView = PlanItem & {
  status: ItemStatus;
  /** 첫 응시(본시험) id — 재시험 시작에 쓴다 */
  rootAttemptId: string | null;
  /** 시작했지만 아직 안 낸 응시 (이어 보기) */
  openAttemptId: string | null;
  takenOn: DateKey | null;
  /** 예정일보다 늦게 본 날 수 (제때 = 0) */
  lateDays: number;
  firstScore: number | null;
  latestScore: number | null;
  /** 제출한 재시험 회차 수 */
  retakeRounds: number;
  passScore: number;
};

export type Thresholds = { daily: number; weekly: number };

export type PlanSummary = {
  /** 다음에 볼 Day (다 봤으면 null) */
  currentDay: number | null;
  totalDays: number;
  /** 진도율 = 통과한 Day / 오늘까지 예정된 Day (예정이 없으면 null) */
  progressRate: number | null;
  pace: "on" | "behind";
  overdue: number;
  openRetakes: number;
  /** 최근 7일(어제까지) 예정된 일일 시험 중 본 비율 */
  rate7d: number | null;
  /** 일일 시험 첫 응시 평균 점수 */
  avgScore: number | null;
  /** 오늘 일일 시험이 있는가 / 봤는가 */
  dueToday: boolean;
  tookToday: boolean;
  /** 오늘까지 연속으로 진도 시험을 하나도 안 본 수업일 수 */
  missedStreak: number;
};

function isOpen(a: AttemptLite) {
  return a.status === "ASSIGNED" || a.status === "IN_PROGRESS";
}

function byRound(a: AttemptLite, b: AttemptLite) {
  return a.round - b.round;
}

/** 본시험·재시험 묶음에서 상태에 필요한 값 */
export function chainState(root: AttemptLite | null, retakes: AttemptLite[], passScore: number | null) {
  const submitted = [root, ...retakes.slice().sort(byRound)].filter(
    (a): a is AttemptLite => !!a && a.status === "SUBMITTED",
  );
  const latest = submitted.at(-1) ?? null;
  const rootDone = root?.status === "SUBMITTED";
  const passed = latest != null && (passScore == null || (latest.score ?? 0) >= passScore);
  return {
    taken: rootDone,
    passed: rootDone && passed,
    failed: rootDone && !passed,
    firstScore: rootDone ? root!.score : null,
    latestScore: latest?.score ?? null,
    retakeRounds: submitted.filter((a) => a.retakeOfAttemptId).length,
    openAttemptId: [root, ...retakes].find((a) => a && isOpen(a))?.id ?? null,
  };
}

/** 같은 시험에 본시험이 여럿이면(만료 후 다시 시작 등) 낸 것 → 열린 것 순으로 하나 */
function pickRoot(candidates: AttemptLite[]): AttemptLite | null {
  return (
    candidates.find((a) => a.status === "SUBMITTED") ?? candidates.find(isOpen) ?? null
  );
}

export function evaluatePlan(
  cfg: PlanConfig,
  thresholds: Thresholds,
  attempts: AttemptLite[],
  today: DateKey,
): { items: ItemView[]; summary: PlanSummary } {
  const live = attempts.filter((a) => a.status !== "EXPIRED");
  const roots = new Map<string, AttemptLite[]>();
  const retakesOf = new Map<string, AttemptLite[]>();
  for (const a of live) {
    if (a.retakeOfAttemptId) {
      (retakesOf.get(a.retakeOfAttemptId) ?? retakesOf.set(a.retakeOfAttemptId, []).get(a.retakeOfAttemptId)!).push(a);
    } else if ((a.kind === "DAILY" || a.kind === "WEEKLY") && a.dayFrom != null) {
      const k = itemKey(a.kind, a.dayFrom);
      (roots.get(k) ?? roots.set(k, []).get(k)!).push(a);
    }
  }

  const items: ItemView[] = planItems(cfg).map((it) => {
    const passScore = it.kind === "DAILY" ? thresholds.daily : thresholds.weekly;
    const root = pickRoot(roots.get(itemKey(it.kind, it.dayFrom)) ?? []);
    const chain = chainState(root, root ? retakesOf.get(root.id) ?? [] : [], passScore);
    const takenOn = chain.taken && root?.submittedAt ? kstDateKey(root.submittedAt) : null;
    const due = root?.dueDate ?? it.dueDate;
    const status: ItemStatus = chain.passed
      ? "passed"
      : chain.failed
        ? "retake"
        : it.dueDate > today
          ? "upcoming"
          : it.dueDate === today
            ? "today"
            : "overdue";
    return {
      ...it,
      status,
      rootAttemptId: root?.id ?? null,
      openAttemptId: chain.openAttemptId,
      takenOn,
      lateDays: takenOn ? Math.max(0, daysBetween(due, takenOn)) : 0,
      firstScore: chain.firstScore,
      latestScore: chain.latestScore,
      retakeRounds: chain.retakeRounds,
      passScore,
    };
  });

  const dailies = items.filter((i) => i.kind === "DAILY");
  const dueSoFar = dailies.filter((i) => i.dueDate <= today);
  const last7 = dailies.filter((i) => i.dueDate < today && i.dueDate >= addDays(today, -7));
  const taken = dailies.filter((i) => i.takenOn);
  const overdue = items.filter((i) => i.status === "overdue").length;
  const todayDaily = dailies.find((i) => i.dueDate === today);

  // 미응시 = 수업일에 진도 시험(밀린 것·재시험 포함)을 하나도 안 낸 날. 밀린 Day 를 따라잡는 날은 응시로 친다.
  const showedUp = new Set(
    live
      .filter((a) => a.kind !== "EXTRA" && a.status === "SUBMITTED" && a.submittedAt)
      .map((a) => kstDateKey(a.submittedAt!)),
  );
  let missedStreak = 0;
  for (let i = dueSoFar.length - 1; i >= 0 && !showedUp.has(dueSoFar[i].dueDate); i--) missedStreak++;

  return {
    items,
    summary: {
      currentDay: dailies.find((i) => !i.takenOn)?.dayFrom ?? null,
      totalDays: cfg.totalDays,
      progressRate: dueSoFar.length ? dueSoFar.filter((i) => i.status === "passed").length / dueSoFar.length : null,
      pace: overdue > 0 ? "behind" : "on",
      overdue,
      openRetakes: items.filter((i) => i.status === "retake").length,
      rate7d: last7.length ? last7.filter((i) => i.takenOn).length / last7.length : null,
      avgScore: taken.length ? taken.reduce((s, i) => s + (i.firstScore ?? 0), 0) / taken.length : null,
      dueToday: !!todayDaily,
      tookToday: !!todayDaily?.takenOn,
      missedStreak,
    },
  };
}

/**
 * 지금 시작할 수 있는 진도 시험 — 밀린 것 중 가장 오래된 것 1개 + 오늘 것 중 첫 번째 1개.
 * 앞으로 볼 Day(예정일이 오늘 뒤)는 미리 못 본다. 밀린 게 있어도 오늘 것은 볼 수 있다(경고만).
 */
export function startableKeys(items: ItemView[], today: DateKey): Set<string> {
  const todo = items.filter((i) => !i.takenOn && i.dueDate <= today);
  const out = new Set<string>();
  const oldest = todo.find((i) => i.dueDate < today);
  const todays = todo.find((i) => i.dueDate === today);
  if (oldest) out.add(itemKey(oldest.kind, oldest.dayFrom));
  if (todays) out.add(itemKey(todays.kind, todays.dayFrom));
  return out;
}

/** 단어장 unit 라벨을 Day 순서로 — 출제 화면과 같은 정렬("Day 2" < "Day 10") */
export function sortUnits(units: string[]): string[] {
  return [...new Set(units.filter(Boolean))].sort((a, b) => a.localeCompare(b, "ko", { numeric: true }));
}

// ─── 추가 시험 (선생님 출제) ─────────────────────────────────────────────

export type ExtraAttemptLite = AttemptLite & {
  examDueDate: DateKey | null;
  passScore: number | null;
  retakeOnFail: boolean;
};

export type ExtraStatus = "todo" | "overdue" | "passed" | "retake" | "failed" | "done";

/** 추가 시험 1건(본시험 + 그 재시험들)의 상태 */
export function extraStatus(root: ExtraAttemptLite, retakes: AttemptLite[], today: DateKey): ExtraStatus {
  const chain = chainState(root, root.retakeOnFail ? retakes : [], root.passScore);
  if (chain.taken) {
    if (root.passScore == null) return "done";
    if (chain.passed) return "passed";
    return root.retakeOnFail ? "retake" : "failed";
  }
  return root.examDueDate && root.examDueDate < today ? "overdue" : "todo";
}
