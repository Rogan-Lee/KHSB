// 영단어 진도 관리 — DB 를 읽고 쓰는 핵심 로직. 계산은 src/lib/vocab-plan.ts(순수 함수).
// 웹 서버 액션(src/actions/vocab-plan.ts), 학생 포털, 모바일 API, cron 이 같이 쓴다.
// 인증·권한 검사는 호출 측 책임. 오류는 MobileApiError(한국어 메시지 + HTTP 상태).
//
// 진도 시험은 미리 만들어 두지 않는다 — 학생이 "시작"을 누를 때 반·Day 당 시험(VocabExam) 1개를
// 찾거나 만들고, 그 학생의 응시(VocabAttempt)를 만든다. 그래서 출제 cron 이 없다.

import { revalidatePath } from "next/cache";

import type { VocabExamKind } from "@/generated/prisma/enums";
import { MobileApiError } from "@/lib/mobile-auth";
import { queueStaffAlert, STAFF_PUSH_ROUTES } from "@/lib/mobile-push";
import { prisma } from "@/lib/prisma";
import { vocabExpiresAt } from "@/lib/token-auth";
import { todayKST } from "@/lib/utils";
import {
  DEFAULT_WEEKDAY_RULES,
  addDays,
  chainState,
  dateFromKey,
  dateKeyOf,
  daysBetween,
  evaluatePlan,
  expandRanges,
  extraStatus,
  isDateKey,
  itemKey,
  kstDateKey,
  parseWeekdayRules,
  sortUnits,
  startableKeys,
  type AttemptLite,
  type DateKey,
  type ExtraAttemptLite,
  type ExtraStatus,
  type ItemView,
  type PlanConfig,
  type PlanKind,
  type PlanSummary,
  type Thresholds,
  type WeekdayRule,
} from "@/lib/vocab-plan";
import { newShuffleSeed } from "@/lib/vocab-shuffle";

export const VOCAB_ADMIN_PATH = "/vocab-test";
/** 사유 연기 사후 등록 허용 일수 (오늘 포함 3일 전까지) */
export const DEFERRAL_BACKFILL_DAYS = 3;
const DEFERRAL_MAX_SPAN_DAYS = 31;
const DEFERRAL_MAX_AHEAD_DAYS = 90;
const MAX_REASON_LEN = 300;

export const todayKey = (): DateKey => dateKeyOf(todayKST());

// ─── 계획 불러오기 ─────────────────────────────────────────────────────

export type StudentPlan = {
  studentId: string;
  course: {
    id: string;
    name: string;
    bookId: string;
    bookName: string;
    dailyQuestions: number | null;
    weeklyQuestions: number;
    direction: "EN_TO_KO" | "KO_TO_EN" | "MIXED";
    perQuestionSeconds: number;
    createdById: string;
  };
  /** Day k 의 unit 라벨 = units[k-1] */
  units: string[];
  cfg: PlanConfig;
  thresholds: Thresholds;
  weekdayRules: WeekdayRule[];
  /** 학생 개별 요일 규칙이 있는가 (없으면 반 규칙) */
  customWeekdays: boolean;
};

const enrollmentSelect = {
  studentId: true,
  startDate: true,
  startDay: true,
  weekdayRules: true,
  dailyPassScore: true,
  weeklyPassScore: true,
  course: {
    select: {
      id: true,
      name: true,
      bookId: true,
      weekdayRules: true,
      dailyPassScore: true,
      weeklyPassScore: true,
      dailyQuestions: true,
      weeklyQuestions: true,
      direction: true,
      perQuestionSeconds: true,
      isArchived: true,
      createdById: true,
      book: { select: { name: true } },
    },
  },
} as const;

/**
 * 진도 대상 학생들의 계획. studentIds 를 안 주면 진도 대상 전원(재원·대상 활성·반 지정·시작일 있음).
 * 반이 보관됐거나 시작일이 없으면 빠진다.
 */
export async function loadPlans(studentIds?: string[]): Promise<Map<string, StudentPlan>> {
  const enrollments = await prisma.vocabTestEnrollment.findMany({
    where: {
      isActive: true,
      courseId: { not: null },
      startDate: { not: null },
      course: { isArchived: false },
      student: { status: "ACTIVE" },
      ...(studentIds ? { studentId: { in: studentIds } } : {}),
    },
    select: enrollmentSelect,
  });
  if (enrollments.length === 0) return new Map();

  const bookIds = [...new Set(enrollments.map((e) => e.course!.bookId))];
  const ids = enrollments.map((e) => e.studentId);
  const [unitRows, closedRows, deferrals] = await Promise.all([
    prisma.vocabBookEntry.groupBy({ by: ["bookId", "unit"], where: { bookId: { in: bookIds } } }),
    prisma.vocabClosedDay.findMany({ select: { date: true } }),
    prisma.vocabDeferral.findMany({
      where: { studentId: { in: ids }, status: "APPROVED" },
      select: { studentId: true, fromDate: true, toDate: true },
    }),
  ]);

  const unitsByBook = new Map<string, string[]>();
  for (const id of bookIds) {
    unitsByBook.set(id, sortUnits(unitRows.filter((r) => r.bookId === id).map((r) => r.unit ?? "")));
  }
  const closed = new Set(closedRows.map((r) => dateKeyOf(r.date)));
  const deferredBy = new Map<string, { from: DateKey; to: DateKey }[]>();
  for (const d of deferrals) {
    const list = deferredBy.get(d.studentId) ?? [];
    list.push({ from: dateKeyOf(d.fromDate), to: dateKeyOf(d.toDate) });
    deferredBy.set(d.studentId, list);
  }

  const out = new Map<string, StudentPlan>();
  for (const e of enrollments) {
    const c = e.course!;
    const units = unitsByBook.get(c.bookId) ?? [];
    const own = parseWeekdayRules(e.weekdayRules);
    const weekdayRules = own ?? parseWeekdayRules(c.weekdayRules) ?? DEFAULT_WEEKDAY_RULES;
    out.set(e.studentId, {
      studentId: e.studentId,
      course: {
        id: c.id,
        name: c.name,
        bookId: c.bookId,
        bookName: c.book.name,
        dailyQuestions: c.dailyQuestions,
        weeklyQuestions: c.weeklyQuestions,
        direction: c.direction,
        perQuestionSeconds: c.perQuestionSeconds,
        createdById: c.createdById,
      },
      units,
      cfg: {
        startDate: dateKeyOf(e.startDate!),
        startDay: e.startDay,
        totalDays: units.length,
        weekdayRules,
        closed,
        deferred: expandRanges(deferredBy.get(e.studentId) ?? []),
      },
      thresholds: {
        daily: e.dailyPassScore ?? c.dailyPassScore,
        weekly: e.weeklyPassScore ?? c.weeklyPassScore,
      },
      weekdayRules,
      customWeekdays: !!own,
    });
  }
  return out;
}

const attemptSelect = {
  id: true,
  studentId: true,
  status: true,
  score: true,
  submittedAt: true,
  dueDate: true,
  round: true,
  retakeOfAttemptId: true,
  assignedAt: true,
  expiresAt: true,
  exam: {
    select: { kind: true, dayFrom: true, dueDate: true, passScore: true, retakeOnFail: true, title: true },
  },
} as const;

type AttemptRow = {
  id: string;
  studentId: string;
  status: AttemptLite["status"];
  score: number | null;
  submittedAt: Date | null;
  dueDate: Date | null;
  round: number;
  retakeOfAttemptId: string | null;
  assignedAt: Date;
  expiresAt: Date | null;
  exam: {
    kind: VocabExamKind;
    dayFrom: number | null;
    dueDate: Date | null;
    passScore: number | null;
    retakeOnFail: boolean;
    title: string;
  };
};

/** 링크 기한(expiresAt)이 지난 미제출 응시 — 열면 EXPIRED 로 바뀌므로 미리 만료로 본다 */
function isTimedOut(a: { status: string; expiresAt: Date | null }, now = Date.now()) {
  return a.status !== "SUBMITTED" && !!a.expiresAt && a.expiresAt.getTime() <= now;
}

/** 이어 볼 수 있는 응시 조건 (DB where) */
const liveOpenWhere = () => ({
  status: { in: ["ASSIGNED", "IN_PROGRESS"] as ("ASSIGNED" | "IN_PROGRESS")[] },
  OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
});

function toLite(a: AttemptRow): ExtraAttemptLite & { title: string; assignedAt: Date } {
  return {
    id: a.id,
    kind: a.exam.kind,
    dayFrom: a.exam.dayFrom,
    status: isTimedOut(a) ? "EXPIRED" : a.status,
    score: a.score,
    submittedAt: a.submittedAt,
    dueDate: a.dueDate ? dateKeyOf(a.dueDate) : null,
    round: a.round,
    retakeOfAttemptId: a.retakeOfAttemptId,
    examDueDate: a.exam.dueDate ? dateKeyOf(a.exam.dueDate) : null,
    passScore: a.exam.passScore,
    retakeOnFail: a.exam.retakeOnFail,
    title: a.exam.title,
    assignedAt: a.assignedAt,
  };
}

/**
 * 학생별 응시 기록 (진도 시험·재시험 전부 + 추가 시험).
 * ponytail: 학생당 응시 전체를 읽는다(학기 끝 무렵 90명 × 150건 ≈ 1만 행, 필요한 칸만).
 * 대시보드 egress 가 문제 되면 학생·Day 별 최신 결과만 SQL 로 묶어 오기.
 */
async function loadAttempts(studentIds: string[]) {
  const rows = (await prisma.vocabAttempt.findMany({
    where: { studentId: { in: studentIds } },
    select: attemptSelect,
    orderBy: { assignedAt: "asc" },
  })) as AttemptRow[];
  const by = new Map<string, ReturnType<typeof toLite>[]>();
  for (const r of rows) {
    const list = by.get(r.studentId) ?? [];
    list.push(toLite(r));
    by.set(r.studentId, list);
  }
  return by;
}

// ─── 추가 시험 상태 ────────────────────────────────────────────────────

export type ExtraView = {
  attemptId: string;
  title: string;
  status: ExtraStatus;
  dueDate: DateKey | null;
  assignedAt: string;
  passScore: number | null;
  firstScore: number | null;
  latestScore: number | null;
  retakeRounds: number;
  /** 이어 볼 응시 (본시험 또는 재시험) */
  openAttemptId: string | null;
};

function evaluateExtras(attempts: ReturnType<typeof toLite>[], today: DateKey): ExtraView[] {
  const live = attempts.filter((a) => a.status !== "EXPIRED");
  const retakesOf = new Map<string, AttemptLite[]>();
  for (const a of live) {
    if (!a.retakeOfAttemptId) continue;
    const list = retakesOf.get(a.retakeOfAttemptId) ?? [];
    list.push(a);
    retakesOf.set(a.retakeOfAttemptId, list);
  }
  return live
    .filter((a) => a.kind === "EXTRA" && !a.retakeOfAttemptId)
    .map((root) => {
      const retakes = retakesOf.get(root.id) ?? [];
      const chain = chainState(root, root.retakeOnFail ? retakes : [], root.passScore);
      return {
        attemptId: root.id,
        title: root.title,
        status: extraStatus(root, retakes, today),
        dueDate: root.examDueDate,
        assignedAt: root.assignedAt.toISOString(),
        passScore: root.passScore,
        firstScore: chain.firstScore,
        latestScore: chain.latestScore,
        retakeRounds: chain.retakeRounds,
        openAttemptId: chain.openAttemptId,
      };
    });
}

// ─── 학생 1명 화면 (학생 앱·포털·직원 상세 공용) ──────────────────────────

export type PlanItemView = ItemView & {
  key: string;
  title: string;
  /** 지금 시작할 수 있는가 (이어 보기 포함) */
  startable: boolean;
  /** 시작 전에 직전 Day 복습 체크가 필요한가 */
  needsReview: boolean;
  /** 직전 Day 라벨 (복습 범위) */
  reviewLabel: string | null;
};

export type DeferralView = {
  id: string;
  fromDate: DateKey;
  toDate: DateKey;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requestedBy: string;
  requesterName: string | null;
  decidedByName: string | null;
  createdAt: string;
};

export type StudentVocabPlanView = {
  today: DateKey;
  /** 진도 대상이 아니면 null — 추가 시험(extras)은 그래도 보여 준다 */
  plan: {
    courseId: string;
    courseName: string;
    bookName: string;
    startDate: DateKey;
    startDay: number;
    totalDays: number;
    weekdayRules: WeekdayRule[];
    customWeekdays: boolean;
    thresholds: Thresholds;
    summary: PlanSummary;
    items: PlanItemView[];
  } | null;
  extras: ExtraView[];
  deferrals: DeferralView[];
  /** 밀린 과제 = 밀린 진도 + 마감 지난 추가 시험 */
  overdueCount: number;
  /** 미해결 재시험 = 진도 + 추가 시험 */
  openRetakeCount: number;
};

export function itemTitle(kind: PlanKind, dayFrom: number, dayTo: number, units: string[]): string {
  const label = (k: number) => units[k - 1] ?? `Day ${k}`;
  return kind === "DAILY" ? label(dayFrom) : `주간 점검 (${label(dayFrom)}~${label(dayTo)})`;
}

function toDeferralView(d: {
  id: string;
  fromDate: Date;
  toDate: Date;
  reason: string;
  status: DeferralView["status"];
  requestedBy: string;
  requesterName: string | null;
  decidedByName: string | null;
  createdAt: Date;
}): DeferralView {
  return {
    id: d.id,
    fromDate: dateKeyOf(d.fromDate),
    toDate: dateKeyOf(d.toDate),
    reason: d.reason,
    status: d.status,
    requestedBy: d.requestedBy,
    requesterName: d.requesterName,
    decidedByName: d.decidedByName,
    createdAt: d.createdAt.toISOString(),
  };
}

export function buildPlanView(plan: StudentPlan, attempts: AttemptLite[], today: DateKey) {
  const { items, summary } = evaluatePlan(plan.cfg, plan.thresholds, attempts, today);
  const startable = startableKeys(items, today);
  return {
    summary,
    items: items.map((i): PlanItemView => {
      const key = itemKey(i.kind, i.dayFrom);
      const needsReview = i.kind === "DAILY" && i.dayFrom > 1 && !i.openAttemptId;
      return {
        ...i,
        key,
        title: itemTitle(i.kind, i.dayFrom, i.dayTo, plan.units),
        startable: !i.takenOn && (!!i.openAttemptId || startable.has(key)),
        needsReview,
        reviewLabel: needsReview ? (plan.units[i.dayFrom - 2] ?? `Day ${i.dayFrom - 1}`) : null,
      };
    }),
  };
}

export async function getStudentVocabPlan(studentId: string, today = todayKey()): Promise<StudentVocabPlanView> {
  const [plans, attemptsBy, deferrals] = await Promise.all([
    loadPlans([studentId]),
    loadAttempts([studentId]),
    prisma.vocabDeferral.findMany({
      where: { studentId },
      orderBy: { fromDate: "desc" },
      take: 50,
    }),
  ]);
  const plan = plans.get(studentId) ?? null;
  const attempts = attemptsBy.get(studentId) ?? [];
  const extras = evaluateExtras(attempts, today);
  const built = plan ? buildPlanView(plan, attempts, today) : null;

  return {
    today,
    plan:
      plan && built
        ? {
            courseId: plan.course.id,
            courseName: plan.course.name,
            bookName: plan.course.bookName,
            startDate: plan.cfg.startDate,
            startDay: plan.cfg.startDay,
            totalDays: plan.cfg.totalDays,
            weekdayRules: plan.weekdayRules,
            customWeekdays: plan.customWeekdays,
            thresholds: plan.thresholds,
            summary: built.summary,
            items: built.items,
          }
        : null,
    extras,
    deferrals: deferrals.map(toDeferralView),
    overdueCount: (built?.summary.overdue ?? 0) + extras.filter((e) => e.status === "overdue").length,
    openRetakeCount: (built?.summary.openRetakes ?? 0) + extras.filter((e) => e.status === "retake").length,
  };
}

// ─── 운영진 대시보드 ───────────────────────────────────────────────────

export type ProgressBoardRow = {
  studentId: string;
  name: string;
  grade: string;
  seat: string | null;
  courseId: string;
  courseName: string;
  startDate: DateKey;
  currentDay: number | null;
  totalDays: number;
  progressRate: number | null;
  pace: "on" | "behind";
  overdue: number;
  openRetakes: number;
  rate7d: number | null;
  avgScore: number | null;
  dueToday: boolean;
  tookToday: boolean;
  missedStreak: number;
};

export type ProgressBoard = {
  today: DateKey;
  rows: ProgressBoardRow[];
  todayStats: { targets: number; took: number; missed: number };
};

export async function getVocabProgressBoard(today = todayKey()): Promise<ProgressBoard> {
  const plans = await loadPlans();
  const ids = [...plans.keys()];
  if (ids.length === 0) return { today, rows: [], todayStats: { targets: 0, took: 0, missed: 0 } };

  const [students, attemptsBy] = await Promise.all([
    prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, grade: true, seat: true } }),
    loadAttempts(ids),
  ]);

  const rows: ProgressBoardRow[] = [];
  for (const s of students) {
    const plan = plans.get(s.id)!;
    const attempts = attemptsBy.get(s.id) ?? [];
    const { summary } = evaluatePlan(plan.cfg, plan.thresholds, attempts, today);
    const extras = evaluateExtras(attempts, today);
    rows.push({
      studentId: s.id,
      name: s.name,
      grade: s.grade,
      seat: s.seat,
      courseId: plan.course.id,
      courseName: plan.course.name,
      startDate: plan.cfg.startDate,
      currentDay: summary.currentDay,
      totalDays: summary.totalDays,
      progressRate: summary.progressRate,
      pace: summary.pace,
      overdue: summary.overdue + extras.filter((e) => e.status === "overdue").length,
      openRetakes: summary.openRetakes + extras.filter((e) => e.status === "retake").length,
      rate7d: summary.rate7d,
      avgScore: summary.avgScore,
      dueToday: summary.dueToday,
      tookToday: summary.tookToday,
      missedStreak: summary.missedStreak,
    });
  }
  const targets = rows.filter((r) => r.dueToday);
  return {
    today,
    rows,
    todayStats: {
      targets: targets.length,
      took: targets.filter((r) => r.tookToday).length,
      missed: targets.filter((r) => !r.tookToday).length,
    },
  };
}

// ─── 진도 시험 시작 ────────────────────────────────────────────────────

export type StartedAttempt = { attemptId: string; token: string };

async function lockStudent(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], key: string) {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${key}))) AS l`;
}

/** 반·Day 시험(공용)을 찾거나 만든다 */
async function ensureCourseExam(plan: StudentPlan, kind: PlanKind, dayFrom: number, dayTo: number) {
  const where = { courseId_kind_dayFrom: { courseId: plan.course.id, kind, dayFrom } };
  const existing = await prisma.vocabExam.findUnique({ where, select: { id: true, questionCount: true } });
  if (existing) return existing;

  const units = plan.units.slice(dayFrom - 1, dayTo);
  if (units.length === 0) throw new MobileApiError("단어장에 이 Day 가 없어요", 404);
  const pool = await prisma.vocabBookEntry.count({ where: { bookId: plan.course.bookId, unit: { in: units } } });
  if (pool === 0) throw new MobileApiError("이 Day 에 단어가 없어요", 404);
  const wanted = kind === "DAILY" ? (plan.course.dailyQuestions ?? pool) : plan.course.weeklyQuestions;

  try {
    return await prisma.vocabExam.create({
      data: {
        title: `${plan.course.name} · ${itemTitle(kind, dayFrom, dayTo, plan.units)}`,
        bookId: plan.course.bookId,
        direction: plan.course.direction,
        questionCount: Math.max(1, Math.min(wanted, pool)),
        perQuestionSeconds: plan.course.perQuestionSeconds,
        units,
        shuffle: true,
        createdById: plan.course.createdById,
        kind,
        courseId: plan.course.id,
        dayFrom,
        dayTo,
      },
      select: { id: true, questionCount: true },
    });
  } catch (e) {
    // 두 학생이 같은 Day 를 동시에 시작 — 먼저 만든 것을 쓴다
    if ((e as { code?: string }).code === "P2002") {
      const again = await prisma.vocabExam.findUnique({ where, select: { id: true, questionCount: true } });
      if (again) return again;
    }
    throw e;
  }
}

/**
 * 진도 시험(일일·주간) 시작 — 이미 시작한 응시가 있으면 그것을 이어 본다.
 * 밀린 것 중 가장 오래된 것과 오늘 것만 시작할 수 있다(미리 보기 없음). 일일 시험은 직전 Day 복습 체크 필수.
 */
export async function startPlanItem(
  studentId: string,
  input: { kind: unknown; dayFrom: unknown; reviewed?: unknown },
  today = todayKey(),
): Promise<StartedAttempt> {
  const kind = input.kind === "DAILY" || input.kind === "WEEKLY" ? input.kind : null;
  const dayFrom = Number(input.dayFrom);
  if (!kind || !Number.isInteger(dayFrom) || dayFrom < 1) throw new MobileApiError("시험을 찾을 수 없습니다", 400);

  const plans = await loadPlans([studentId]);
  const plan = plans.get(studentId);
  if (!plan) throw new MobileApiError("영단어 진도 대상이 아니에요", 404);
  const attempts = (await loadAttempts([studentId])).get(studentId) ?? [];
  const view = buildPlanView(plan, attempts, today);
  const item = view.items.find((i) => i.kind === kind && i.dayFrom === dayFrom);
  if (!item) throw new MobileApiError("시험을 찾을 수 없습니다", 404);

  if (item.openAttemptId) return tokenOf(item.openAttemptId);
  if (item.takenOn) throw new MobileApiError("이미 본 시험이에요", 409);
  if (!item.startable) {
    throw new MobileApiError(
      item.dueDate > today ? "아직 볼 수 없는 Day 예요" : "밀린 시험을 오래된 것부터 봐 주세요",
      409,
    );
  }
  if (item.needsReview && input.reviewed !== true) {
    throw new MobileApiError(`${item.reviewLabel} 복습을 먼저 체크해 주세요`, 400);
  }

  const exam = await ensureCourseExam(plan, kind, item.dayFrom, item.dayTo);
  return prisma.$transaction(async (tx) => {
    await lockStudent(tx, `vocab-start:${studentId}`);
    // 잠금 안에서 다시 확인 — 연속 탭으로 응시가 두 개 생기지 않게
    const dup = await tx.vocabAttempt.findFirst({
      where: {
        studentId,
        examId: exam.id,
        retakeOfAttemptId: null,
        OR: [{ status: "SUBMITTED" }, liveOpenWhere()],
      },
      select: { id: true, token: true },
    });
    if (dup) return { attemptId: dup.id, token: dup.token };
    const created = await tx.vocabAttempt.create({
      data: {
        examId: exam.id,
        studentId,
        assignedById: plan.course.createdById,
        totalQuestions: exam.questionCount,
        expiresAt: vocabExpiresAt(),
        shuffleSeed: newShuffleSeed(),
        dueDate: dateFromKey(item.dueDate),
        reviewedAt: item.needsReview ? new Date() : null,
      },
      select: { id: true, token: true },
    });
    return { attemptId: created.id, token: created.token };
  });
}

async function tokenOf(attemptId: string): Promise<StartedAttempt> {
  const a = await prisma.vocabAttempt.findUnique({ where: { id: attemptId }, select: { id: true, token: true } });
  if (!a) throw new MobileApiError("응시 기록을 찾을 수 없습니다", 404);
  return { attemptId: a.id, token: a.token };
}

// ─── 재시험 ───────────────────────────────────────────────────────────

/**
 * 재시험 시작 — 첫 응시에서 틀린 단어만, 회차가 바뀌어도 같은 단어 묶음으로.
 * 진도 시험이거나 "미통과 시 재시험"을 켠 추가 시험이고, 최신 회차가 기준 미달일 때만.
 */
export async function startRetake(studentId: string, rootAttemptId: string): Promise<StartedAttempt> {
  const root = await prisma.vocabAttempt.findUnique({
    where: { id: rootAttemptId },
    select: {
      id: true,
      studentId: true,
      status: true,
      score: true,
      round: true,
      retakeOfAttemptId: true,
      examId: true,
      exam: true,
      submittedAt: true,
      dueDate: true,
    },
  });
  if (!root || root.studentId !== studentId || root.retakeOfAttemptId) {
    throw new MobileApiError("시험을 찾을 수 없습니다", 404);
  }
  if (root.status !== "SUBMITTED") throw new MobileApiError("먼저 본시험을 끝내 주세요", 409);

  let passScore: number | null;
  if (root.exam.kind === "EXTRA") {
    if (!root.exam.retakeOnFail) throw new MobileApiError("재시험이 없는 시험이에요", 409);
    passScore = root.exam.passScore;
  } else {
    const plan = (await loadPlans([studentId])).get(studentId);
    passScore = root.exam.kind === "WEEKLY"
      ? (plan?.thresholds.weekly ?? 85)
      : (plan?.thresholds.daily ?? 90);
  }

  const allRetakes = await prisma.vocabAttempt.findMany({
    where: { retakeOfAttemptId: root.id },
    select: { id: true, token: true, status: true, score: true, round: true, examId: true, submittedAt: true, expiresAt: true },
    orderBy: { round: "asc" },
  });
  const retakes = allRetakes.filter((r) => r.status !== "EXPIRED" && !isTimedOut(r));
  const open = retakes.find((r) => r.status === "ASSIGNED" || r.status === "IN_PROGRESS");
  if (open) return { attemptId: open.id, token: open.token };

  const lite = (a: { id: string; status: AttemptLite["status"]; score: number | null; round: number; submittedAt: Date | null }, isRetake: boolean): AttemptLite => ({
    id: a.id,
    kind: root.exam.kind,
    dayFrom: root.exam.dayFrom,
    status: a.status,
    score: a.score,
    submittedAt: a.submittedAt,
    dueDate: null,
    round: a.round,
    retakeOfAttemptId: isRetake ? root.id : null,
  });
  const chain = chainState(lite(root, false), retakes.map((r) => lite(r, true)), passScore);
  if (chain.passed) throw new MobileApiError("이미 통과한 시험이에요", 409);

  // 재시험 시험지는 첫 회차 때 한 번 만들고 이후 회차가 같이 쓴다
  let examId = allRetakes[0]?.examId ?? null;
  let questionCount: number;
  if (examId) {
    questionCount = (await prisma.vocabExam.findUnique({ where: { id: examId }, select: { questionCount: true } }))!
      .questionCount;
  } else {
    const wrong = await prisma.vocabAttemptItem.findMany({
      where: { attemptId: root.id, isCorrect: false },
      orderBy: { order: "asc" },
      select: { entryId: true },
    });
    const entryIds = [...new Set(wrong.map((w) => w.entryId))];
    if (entryIds.length === 0) throw new MobileApiError("틀린 단어가 없어 재시험이 필요 없어요", 409);
    const exam = await prisma.vocabExam.create({
      data: {
        title: `재시험: ${root.exam.title}`,
        bookId: root.exam.bookId,
        direction: root.exam.direction,
        questionCount: entryIds.length,
        perQuestionSeconds: root.exam.perQuestionSeconds,
        units: [],
        entryIds,
        shuffle: true,
        retakeOfId: root.examId,
        createdById: root.exam.createdById,
        kind: root.exam.kind,
        courseId: null,
        dayFrom: root.exam.dayFrom,
        dayTo: root.exam.dayTo,
        passScore: root.exam.passScore,
        retakeOnFail: root.exam.retakeOnFail,
      },
      select: { id: true, questionCount: true },
    });
    examId = exam.id;
    questionCount = exam.questionCount;
  }

  const finalExamId = examId;
  return prisma.$transaction(async (tx) => {
    await lockStudent(tx, `vocab-retake:${root.id}`);
    const dup = await tx.vocabAttempt.findFirst({
      where: { retakeOfAttemptId: root.id, ...liveOpenWhere() },
      select: { id: true, token: true },
    });
    if (dup) return { attemptId: dup.id, token: dup.token };
    const last = await tx.vocabAttempt.aggregate({ where: { retakeOfAttemptId: root.id }, _max: { round: true } });
    const created = await tx.vocabAttempt.create({
      data: {
        examId: finalExamId,
        studentId,
        assignedById: root.exam.createdById,
        totalQuestions: questionCount,
        expiresAt: vocabExpiresAt(),
        shuffleSeed: newShuffleSeed(),
        retakeOfAttemptId: root.id,
        round: (last._max.round ?? 0) + 1,
      },
      select: { id: true, token: true },
    });
    return { attemptId: created.id, token: created.token };
  });
}

// ─── 사유 연기 ─────────────────────────────────────────────────────────

export type DeferralInput = { fromDate: unknown; toDate?: unknown; reason: unknown };
export type Requester =
  | { by: "STUDENT"; name: string }
  | { by: "PARENT"; name: string | null }
  | { by: "STAFF"; id: string; name: string | null };

/** 기간 안에 이미 본 진도 시험이 있으면 그날 (연기하면 본 시험까지 밀려 꼬인다) */
async function takenDateIn(studentId: string, from: DateKey, to: DateKey): Promise<DateKey | null> {
  const taken = await prisma.vocabAttempt.findMany({
    where: {
      studentId,
      status: "SUBMITTED",
      retakeOfAttemptId: null,
      exam: { kind: { in: ["DAILY", "WEEKLY"] } },
      submittedAt: { gte: new Date(`${from}T00:00:00+09:00`), lt: new Date(`${addDays(to, 1)}T00:00:00+09:00`) },
    },
    select: { submittedAt: true },
    orderBy: { submittedAt: "asc" },
    take: 1,
  });
  return taken[0]?.submittedAt ? kstDateKey(taken[0].submittedAt) : null;
}

function fmtMd(d: DateKey) {
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
}

async function assertNoConflicts(studentId: string, from: DateKey, to: DateKey, exceptId?: string) {
  const overlap = await prisma.vocabDeferral.findFirst({
    where: {
      studentId,
      status: { in: ["PENDING", "APPROVED"] },
      fromDate: { lte: dateFromKey(to) },
      toDate: { gte: dateFromKey(from) },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true },
  });
  if (overlap) throw new MobileApiError("이미 신청한 기간과 겹쳐요", 409);
  const taken = await takenDateIn(studentId, from, to);
  if (taken) throw new MobileApiError(`${fmtMd(taken)}에는 이미 영단어 시험을 봤어요`, 409);
}

/**
 * 사유 연기 신청(학생·학부모) 또는 등록(직원 — 바로 승인). 사후 등록은 3일 전까지.
 */
export async function createVocabDeferral(
  student: { id: string; name: string },
  input: DeferralInput,
  requester: Requester,
  today = todayKey(),
) {
  const from = input.fromDate;
  const to = input.toDate ?? input.fromDate;
  if (!isDateKey(from) || !isDateKey(to)) throw new MobileApiError("연기할 날짜를 선택해 주세요", 400);
  if (to < from) throw new MobileApiError("끝나는 날이 시작일보다 빠를 수 없어요", 400);
  if (daysBetween(from, to) + 1 > DEFERRAL_MAX_SPAN_DAYS) {
    throw new MobileApiError(`한 번에 ${DEFERRAL_MAX_SPAN_DAYS}일까지 연기할 수 있어요`, 400);
  }
  if (from < addDays(today, -DEFERRAL_BACKFILL_DAYS)) {
    throw new MobileApiError(`지난 날짜는 ${DEFERRAL_BACKFILL_DAYS}일 전까지만 등록할 수 있어요`, 400);
  }
  if (to > addDays(today, DEFERRAL_MAX_AHEAD_DAYS)) throw new MobileApiError("너무 먼 날짜예요", 400);
  const reason = (typeof input.reason === "string" ? input.reason : "").trim();
  if (!reason) throw new MobileApiError("사유를 입력해 주세요", 400);
  if (reason.length > MAX_REASON_LEN) throw new MobileApiError(`사유는 ${MAX_REASON_LEN}자 이하로 적어 주세요`, 400);

  const enrolled = await prisma.vocabTestEnrollment.findFirst({
    where: { studentId: student.id, isActive: true, courseId: { not: null } },
    select: { id: true },
  });
  if (!enrolled) throw new MobileApiError("영단어 진도 대상이 아니에요", 404);
  await assertNoConflicts(student.id, from, to);

  const staff = requester.by === "STAFF";
  const created = await prisma.vocabDeferral.create({
    data: {
      studentId: student.id,
      fromDate: dateFromKey(from),
      toDate: dateFromKey(to),
      reason,
      requestedBy: requester.by,
      requesterName: requester.name,
      status: staff ? "APPROVED" : "PENDING",
      ...(staff ? { decidedById: requester.id, decidedByName: requester.name, decidedAt: new Date() } : {}),
    },
  });

  if (!staff) {
    queueStaffAlert({
      studentId: student.id,
      title: "새 영단어 시험 연기 신청",
      body: `${student.name}${requester.by === "PARENT" ? " 학부모" : ""} — ${fmtMd(from)}${to !== from ? `~${fmtMd(to)}` : ""} · ${reason}`,
      url: STAFF_PUSH_ROUTES.approvals,
    });
  }
  revalidatePath("/approvals");
  revalidatePath(VOCAB_ADMIN_PATH);
  return toDeferralView(created);
}

/** 연기 신청 승인/거절 (직원). 대기 중인 것만. 승인할 때 겹침·이미 본 시험을 다시 확인한다. */
export async function decideVocabDeferral(
  id: string,
  decision: "approve" | "reject",
  decider: { id: string; name: string | null },
) {
  const d = await prisma.vocabDeferral.findUnique({ where: { id } });
  if (!d) throw new MobileApiError("신청을 찾을 수 없습니다", 404);
  if (d.status !== "PENDING") throw new MobileApiError("이미 처리된 신청이에요. 목록을 새로고침해 주세요", 409);
  if (decision === "approve") {
    await assertNoConflicts(d.studentId, dateKeyOf(d.fromDate), dateKeyOf(d.toDate), d.id);
  }
  const updated = await prisma.vocabDeferral.update({
    where: { id },
    data: {
      status: decision === "approve" ? "APPROVED" : "REJECTED",
      decidedById: decider.id,
      decidedByName: decider.name,
      decidedAt: new Date(),
    },
    include: { student: { select: { id: true, name: true, grade: true } } },
  });
  revalidatePath("/approvals");
  revalidatePath(VOCAB_ADMIN_PATH);
  return { ...toDeferralView(updated), student: updated.student };
}

/** 직원이 연기를 지움 — 승인된 연기를 지우면 일정이 원래대로 당겨진다 */
export async function deleteVocabDeferral(id: string) {
  await prisma.vocabDeferral.delete({ where: { id } }).catch(() => {
    throw new MobileApiError("신청을 찾을 수 없습니다", 404);
  });
  revalidatePath("/approvals");
  revalidatePath(VOCAB_ADMIN_PATH);
}

export type StaffDeferralView = DeferralView & { student: { id: string; name: string; grade: string; seat: string | null } };

/** 승인함용 — 대기 전부 + 최근 처리 14일 */
export async function listVocabDeferrals(options: { history: boolean }): Promise<StaffDeferralView[]> {
  const since = new Date(Date.now() - 14 * 86_400_000);
  const rows = await prisma.vocabDeferral.findMany({
    where: options.history
      ? { status: { in: ["APPROVED", "REJECTED"] }, decidedAt: { gte: since } }
      : { status: "PENDING" },
    orderBy: options.history ? { decidedAt: "desc" } : { fromDate: "asc" },
    take: options.history ? 50 : 200,
    include: { student: { select: { id: true, name: true, grade: true, seat: true } } },
  });
  return rows.map((r) => ({ ...toDeferralView(r), student: r.student }));
}

export async function listStudentDeferrals(studentId: string): Promise<DeferralView[]> {
  const rows = await prisma.vocabDeferral.findMany({ where: { studentId }, orderBy: { fromDate: "desc" }, take: 50 });
  return rows.map(toDeferralView);
}

/** 사이드바·승인함 숫자 */
export function pendingVocabDeferralStats() {
  return prisma.vocabDeferral
    .aggregate({ where: { status: "PENDING" }, _count: { _all: true }, _max: { createdAt: true } })
    .then((a) => ({ count: a._count._all, newest: a._max.createdAt }));
}

// ─── 3일 연속 미응시 알림 (cron) ─────────────────────────────────────────

/**
 * 오늘까지 일일 시험을 연속 3번 안 본 학생 → 담당 운영진 앱 푸시.
 * 하루 한 번(23:30 KST) 돈다. 연속 수가 딱 3일 때만 보내서 같은 연속으로 매일 울리지 않는다.
 * ponytail: 같은 날 두 번 돌면 두 번 간다 — cron 이 하루 한 번이라 중복 기록은 두지 않음
 */
export async function checkVocabNoShows(today = todayKey()) {
  const board = await getVocabProgressBoard(today);
  const hit = board.rows.filter((r) => r.missedStreak === 3);
  for (const r of hit) {
    queueStaffAlert({
      studentId: r.studentId,
      title: "영단어 3일 연속 미응시",
      body: `${r.name}(${r.grade}) — ${r.courseName} 일일 시험을 3번 연속 안 봤어요`,
      url: STAFF_PUSH_ROUTES.home,
    });
  }
  return { checked: board.rows.length, alerted: hit.length };
}
