"use server";

// 영단어 진도 관리 — 운영진 서버 액션. 계산·시작·연기 핵심은 src/lib/vocab-plan-core.ts,
// 여기서는 인증 + 반·학생 진도 설정·휴무일 CRUD 만.

import { revalidatePath } from "next/cache";

import { Prisma, type VocabExamDirection } from "@/generated/prisma";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { requireStaff } from "@/lib/roles";
import {
  createVocabDeferral,
  deleteVocabDeferral,
  getStudentVocabPlan,
  todayKey,
  VOCAB_ADMIN_PATH,
} from "@/lib/vocab-plan-core";
import {
  DEFAULT_WEEKDAY_RULES,
  dateFromKey,
  expandRanges,
  isDateKey,
  parseWeekdayRules,
  withWeekdaysFrom,
} from "@/lib/vocab-plan";

async function requireStaffUser() {
  const session = await auth();
  if (!session?.user) throw new Error("로그인이 필요합니다");
  requireStaff(session.user.role);
  return session.user;
}

const DIRECTIONS: VocabExamDirection[] = ["EN_TO_KO", "KO_TO_EN", "MIXED"];

function intIn(v: unknown, min: number, max: number, label: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label}은(는) ${min}~${max} 사이로 입력하세요`);
  return n;
}

function optIntIn(v: unknown, min: number, max: number, label: string): number | null {
  return v === null || v === undefined || v === "" ? null : intIn(v, min, max, label);
}

function dateKey(v: unknown, label: string): string {
  if (!isDateKey(v)) throw new Error(`${label}을 선택하세요`);
  return v;
}

function weekdays(v: unknown): number[] {
  if (!Array.isArray(v)) throw new Error("수업 요일을 선택하세요");
  const days = [...new Set(v.map(Number))].filter((n) => Number.isInteger(n) && n >= 0 && n <= 6).sort();
  if (days.length === 0) throw new Error("수업 요일을 하루 이상 선택하세요");
  return days;
}

// ─── 학생 상세 ─────────────────────────────────────────────────────────

export async function getStudentPlanForStaff(studentId: string) {
  await requireStaffUser();
  return getStudentVocabPlan(studentId);
}

// ─── 반 ───────────────────────────────────────────────────────────────

export type VocabCourseInput = {
  name: string;
  bookId: string;
  dailyPassScore: number;
  weeklyPassScore: number;
  dailyQuestions: number | null;
  weeklyQuestions: number;
  direction: VocabExamDirection;
  perQuestionSeconds: number;
};

async function courseData(input: VocabCourseInput) {
  const name = String(input.name ?? "").trim();
  if (!name) throw new Error("반 이름을 입력하세요");
  if (name.length > 50) throw new Error("반 이름은 50자 이하로 입력하세요");
  const book = await prisma.vocabBook.findUnique({ where: { id: String(input.bookId) }, select: { id: true } });
  if (!book) throw new Error("단어장을 찾을 수 없습니다");
  if (!DIRECTIONS.includes(input.direction)) throw new Error("출제 유형을 선택하세요");
  return {
    name,
    bookId: book.id,
    dailyPassScore: intIn(input.dailyPassScore, 0, 100, "일일 통과 기준"),
    weeklyPassScore: intIn(input.weeklyPassScore, 0, 100, "주간 통과 기준"),
    dailyQuestions: optIntIn(input.dailyQuestions, 1, 500, "일일 문항 수"),
    weeklyQuestions: intIn(input.weeklyQuestions, 1, 500, "주간 문항 수"),
    direction: input.direction,
    perQuestionSeconds: intIn(input.perQuestionSeconds, 0, 600, "문항당 제한시간"),
  };
}

export async function createVocabCourse(input: VocabCourseInput & { weekdays: number[] }) {
  const user = await requireStaffUser();
  const data = await courseData(input);
  const course = await prisma.vocabCourse.create({
    data: {
      ...data,
      // 처음 만든 반은 요일 이력이 없으니 처음부터 이 요일
      weekdayRules: [{ from: DEFAULT_WEEKDAY_RULES[0].from, days: weekdays(input.weekdays) }],
      createdById: user.id,
    },
    select: { id: true },
  });
  revalidatePath(VOCAB_ADMIN_PATH);
  return course.id;
}

export async function updateVocabCourse(courseId: string, input: VocabCourseInput) {
  await requireStaffUser();
  const data = await courseData(input);
  const course = await prisma.vocabCourse.findUnique({ where: { id: courseId }, select: { bookId: true } });
  if (!course) throw new Error("반을 찾을 수 없습니다");
  if (course.bookId !== data.bookId) {
    // 단어장을 바꾸면 Day 번호가 다른 단어를 가리키게 된다 — 이미 시작한 반은 막는다
    const started = await prisma.vocabExam.count({ where: { courseId } });
    if (started > 0) throw new Error("이미 시험을 본 반은 단어장을 바꿀 수 없어요. 새 반을 만들어 주세요");
  }
  await prisma.vocabCourse.update({ where: { id: courseId }, data });
  revalidatePath(VOCAB_ADMIN_PATH);
}

export async function setVocabCourseArchived(courseId: string, archived: boolean) {
  await requireStaffUser();
  await prisma.vocabCourse.update({ where: { id: courseId }, data: { isArchived: archived } });
  revalidatePath(VOCAB_ADMIN_PATH);
}

/** 반 수업 요일 변경 — effectiveFrom 부터만 새 요일 (지난 일정은 그대로) */
export async function setCourseWeekdays(courseId: string, days: number[], effectiveFrom?: string) {
  await requireStaffUser();
  const from = effectiveFrom ? dateKey(effectiveFrom, "적용일") : todayKey();
  const course = await prisma.vocabCourse.findUnique({ where: { id: courseId }, select: { weekdayRules: true } });
  if (!course) throw new Error("반을 찾을 수 없습니다");
  const base = parseWeekdayRules(course.weekdayRules) ?? DEFAULT_WEEKDAY_RULES;
  await prisma.vocabCourse.update({
    where: { id: courseId },
    data: { weekdayRules: withWeekdaysFrom(base, from, weekdays(days)) },
  });
  revalidatePath(VOCAB_ADMIN_PATH);
}

// ─── 학생 진도 설정 ─────────────────────────────────────────────────────

export async function assignStudentsToCourse(
  courseId: string,
  studentIds: string[],
  startDate: string,
  startDay = 1,
) {
  const user = await requireStaffUser();
  const start = dateFromKey(dateKey(startDate, "시작일"));
  const day = intIn(startDay, 1, 1000, "시작 Day");
  const ids = [...new Set((studentIds ?? []).map(String))];
  if (ids.length === 0) throw new Error("학생을 1명 이상 선택하세요");
  const course = await prisma.vocabCourse.findUnique({ where: { id: courseId }, select: { id: true, isArchived: true } });
  if (!course || course.isArchived) throw new Error("반을 찾을 수 없습니다");

  await prisma.$transaction(
    ids.map((studentId) =>
      prisma.vocabTestEnrollment.upsert({
        where: { studentId },
        create: { studentId, enrolledById: user.id, courseId, startDate: start, startDay: day },
        update: { isActive: true, unenrolledAt: null, courseId, startDate: start, startDay: day },
      }),
    ),
  );
  revalidatePath(VOCAB_ADMIN_PATH);
  return { assigned: ids.length };
}

export async function updateStudentPlan(
  studentId: string,
  input: {
    courseId?: string;
    startDate?: string;
    startDay?: number;
    dailyPassScore?: number | null;
    weeklyPassScore?: number | null;
  },
) {
  await requireStaffUser();
  const data: Prisma.VocabTestEnrollmentUncheckedUpdateInput = {};
  if (input.courseId !== undefined) {
    const course = await prisma.vocabCourse.findUnique({ where: { id: input.courseId }, select: { id: true } });
    if (!course) throw new Error("반을 찾을 수 없습니다");
    data.courseId = course.id;
  }
  if (input.startDate !== undefined) data.startDate = dateFromKey(dateKey(input.startDate, "시작일"));
  if (input.startDay !== undefined) data.startDay = intIn(input.startDay, 1, 1000, "시작 Day");
  if (input.dailyPassScore !== undefined) data.dailyPassScore = optIntIn(input.dailyPassScore, 0, 100, "일일 통과 기준");
  if (input.weeklyPassScore !== undefined) data.weeklyPassScore = optIntIn(input.weeklyPassScore, 0, 100, "주간 통과 기준");

  const updated = await prisma.vocabTestEnrollment.updateMany({ where: { studentId }, data });
  if (updated.count === 0) throw new Error("진도 대상 학생이 아니에요");
  revalidatePath(VOCAB_ADMIN_PATH);
}

/** 학생 개별 수업 요일 — days=null 이면 반 요일을 따른다 */
export async function setStudentWeekdays(studentId: string, days: number[] | null, effectiveFrom?: string) {
  await requireStaffUser();
  const enrollment = await prisma.vocabTestEnrollment.findUnique({
    where: { studentId },
    select: { weekdayRules: true, course: { select: { weekdayRules: true } } },
  });
  if (!enrollment) throw new Error("진도 대상 학생이 아니에요");

  let rules: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;
  if (days !== null) {
    const from = effectiveFrom ? dateKey(effectiveFrom, "적용일") : todayKey();
    // 반 규칙을 이어받아 그 뒤에 붙인다 — 지난 일정이 반 요일 그대로 남게
    const base =
      parseWeekdayRules(enrollment.weekdayRules) ??
      parseWeekdayRules(enrollment.course?.weekdayRules) ??
      DEFAULT_WEEKDAY_RULES;
    rules = withWeekdaysFrom(base, from, weekdays(days));
  }
  await prisma.vocabTestEnrollment.update({ where: { studentId }, data: { weekdayRules: rules } });
  revalidatePath(VOCAB_ADMIN_PATH);
}

/** 진도에서 빼기 — 종이 시험 대상(오프라인 성적 탭) 등록은 그대로 둔다 */
export async function removeStudentFromPlan(studentId: string) {
  await requireStaffUser();
  await prisma.vocabTestEnrollment.updateMany({
    where: { studentId },
    data: { courseId: null, startDate: null },
  });
  revalidatePath(VOCAB_ADMIN_PATH);
}

// ─── 학원 휴무일 ───────────────────────────────────────────────────────

export async function addClosedDays(fromDate: string, toDate?: string, label?: string) {
  await requireStaffUser();
  const from = dateKey(fromDate, "날짜");
  const to = toDate ? dateKey(toDate, "끝나는 날") : from;
  if (to < from) throw new Error("끝나는 날이 시작일보다 빠를 수 없어요");
  const dates = [...expandRanges([{ from, to }])];
  if (dates.length > 62) throw new Error("한 번에 62일까지 등록할 수 있어요");
  const cleanLabel = label?.trim().slice(0, 50) || null;
  await prisma.vocabClosedDay.createMany({
    data: dates.map((d) => ({ date: dateFromKey(d), label: cleanLabel })),
    skipDuplicates: true,
  });
  revalidatePath(VOCAB_ADMIN_PATH);
  return { added: dates.length };
}

export async function removeClosedDay(date: string) {
  await requireStaffUser();
  await prisma.vocabClosedDay.deleteMany({ where: { date: dateFromKey(dateKey(date, "날짜")) } });
  revalidatePath(VOCAB_ADMIN_PATH);
}

// ─── 사유 연기 (직원 등록 = 바로 승인) ─────────────────────────────────────

export async function registerDeferralForStudent(studentId: string, fromDate: string, toDate: string, reason: string) {
  const user = await requireStaffUser();
  const student = await prisma.student.findUnique({ where: { id: studentId }, select: { id: true, name: true } });
  if (!student) throw new Error("학생을 찾을 수 없습니다");
  await createVocabDeferral(
    student,
    { fromDate, toDate: toDate || fromDate, reason },
    { by: "STAFF", id: user.id, name: user.name ?? null },
  );
}

export async function deleteDeferral(id: string) {
  await requireStaffUser();
  await deleteVocabDeferral(id);
}
