"use server";

import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { todayKST } from "@/lib/utils";
import { requireAnyStaff, requireFullAccess } from "@/lib/roles";
import { promoteGrade, type PromotionAction } from "@/lib/grade-promotion";
import { revokeAllLinksForStudent } from "@/lib/student-auth";
import { NOT_DEMO } from "@/lib/student-filters";

const studentSchema = z.object({
  name: z.string().min(1, "이름을 입력하세요").max(50),
  phone: z.string().max(20).optional(),
  parentPhone: z.string().min(1, "학부모 연락처를 입력하세요").max(20),
  parentEmail: z.string().email("올바른 이메일 형식이 아닙니다").max(100).optional().or(z.literal("")),
  grade: z.string().min(1, "학년을 선택하세요").max(10),
  school: z.string().max(50).optional(),
  classGroup: z.string().max(50).optional(),
  seat: z.string().max(10).optional(),
  startDate: z.string().min(1, "등원일을 입력하세요"),
  endDate: z.string().optional(),
  birthDate: z.string().optional(),
  mentorId: z.string().optional(),
  internalScoreRange: z.string().max(50).optional(),
  mockScoreRange: z.string().max(50).optional(),
  targetUniversity: z.string().max(100).optional(),
  mentoringNotes: z.string().max(2000).optional(),
  studentInfo: z.string().max(2000).optional(),
  selectedSubjects: z.string().max(500).optional(),
  koreanElective: z.string().max(20).optional(),
  mathElective: z.string().max(20).optional(),
  inquiry1Subject: z.string().max(30).optional(),
  inquiry2Subject: z.string().max(30).optional(),
  admissionType: z.string().max(100).optional(),
  onlineLectures: z.string().max(1000).optional(),
  imageUrl: z.string().max(500).optional(),
});

const TEXT_FIELD_MAX = 2000;

export async function createStudent(formData: FormData) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  const raw = Object.fromEntries(formData.entries());
  const data = studentSchema.parse(raw);

  await prisma.student.create({
    data: {
      ...data,
      phone: data.phone || null,
      parentEmail: data.parentEmail || null,
      school: data.school || null,
      classGroup: data.classGroup && data.classGroup !== "none" ? data.classGroup : null,
      seat: data.seat && data.seat !== "none" ? data.seat : null,
      mentorId: data.mentorId && data.mentorId !== "none" ? data.mentorId : null,
      endDate: data.endDate ? new Date(data.endDate) : null,
      birthDate: data.birthDate ? new Date(data.birthDate) : null,
      startDate: new Date(data.startDate),
      internalScoreRange: data.internalScoreRange || null,
      mockScoreRange: data.mockScoreRange || null,
      targetUniversity: data.targetUniversity || null,
      mentoringNotes: data.mentoringNotes || null,
      studentInfo: data.studentInfo || null,
      selectedSubjects: data.selectedSubjects || null,
      koreanElective: data.koreanElective && data.koreanElective !== "none" ? data.koreanElective : null,
      mathElective: data.mathElective && data.mathElective !== "none" ? data.mathElective : null,
      inquiry1Subject: data.inquiry1Subject && data.inquiry1Subject !== "none" ? data.inquiry1Subject : null,
      inquiry2Subject: data.inquiry2Subject && data.inquiry2Subject !== "none" ? data.inquiry2Subject : null,
      admissionType: data.admissionType || null,
      onlineLectures: data.onlineLectures || null,
      imageUrl: data.imageUrl || null,
    },
  });

  revalidatePath("/students");
  redirect("/students");
}

export async function updateStudent(id: string, formData: FormData) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  const raw = Object.fromEntries(formData.entries());
  const data = studentSchema.parse(raw);

  await prisma.student.update({
    where: { id },
    data: {
      ...data,
      phone: data.phone || null,
      parentEmail: data.parentEmail || null,
      school: data.school || null,
      classGroup: data.classGroup && data.classGroup !== "none" ? data.classGroup : null,
      seat: data.seat && data.seat !== "none" ? data.seat : null,
      mentorId: data.mentorId && data.mentorId !== "none" ? data.mentorId : null,
      endDate: data.endDate ? new Date(data.endDate) : null,
      birthDate: data.birthDate ? new Date(data.birthDate) : null,
      startDate: new Date(data.startDate),
      internalScoreRange: data.internalScoreRange || null,
      mockScoreRange: data.mockScoreRange || null,
      targetUniversity: data.targetUniversity || null,
      mentoringNotes: data.mentoringNotes || null,
      studentInfo: data.studentInfo || null,
      selectedSubjects: data.selectedSubjects || null,
      koreanElective: data.koreanElective && data.koreanElective !== "none" ? data.koreanElective : null,
      mathElective: data.mathElective && data.mathElective !== "none" ? data.mathElective : null,
      inquiry1Subject: data.inquiry1Subject && data.inquiry1Subject !== "none" ? data.inquiry1Subject : null,
      inquiry2Subject: data.inquiry2Subject && data.inquiry2Subject !== "none" ? data.inquiry2Subject : null,
      admissionType: data.admissionType || null,
      onlineLectures: data.onlineLectures || null,
      imageUrl: data.imageUrl || null,
    },
  });

  revalidatePath("/students");
  revalidatePath(`/students/${id}`);
  revalidatePath("/attendance");
}

export async function deleteStudent(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  // 하드 삭제(출결·멘토링·리포트 등 연쇄 삭제) — 원장/SUPER_ADMIN 전용. 일반 퇴실은 checkoutStudent.
  requireFullAccess(session.user.role);

  // 수강료 청구·납부 기록은 금융 기록이라 지우지 않는다 — 기록이 있는 학생은 퇴실 처리로만 정리
  const tuitionInvoices = await prisma.tuitionInvoice.count({ where: { studentId: id } });
  if (tuitionInvoices > 0) {
    throw new Error("수강료 기록이 있는 학생은 삭제할 수 없습니다. 퇴실 처리를 이용해 주세요");
  }

  await prisma.student.delete({ where: { id } });
  revalidatePath("/students");
  redirect("/students");
}

// 퇴실 처리: 소프트 삭제 (상태 변경 + 좌석 반납, 데이터는 보존)
export async function checkoutStudent(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  await prisma.student.update({
    where: { id },
    data: { status: "WITHDRAWN", seat: null },
  });
  // 퇴실 학생의 포털 매직링크 무효화 (validateMagicLink 의 ACTIVE 검사와 별개로 심층 방어)
  await revokeAllLinksForStudent(id);
  revalidatePath("/students");
  revalidatePath("/seat-map");
}

// 재입실 처리: 퇴원 학생을 다시 활성 상태로 전환
export async function readmitStudent(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  await prisma.student.update({
    where: { id },
    data: { status: "ACTIVE" },
  });
  revalidatePath("/students");
}

// 좌석 이동 (빈 자리로)
export async function moveStudentSeat(id: string, newSeat: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  const existing = await prisma.student.findFirst({
    where: { seat: newSeat.trim(), id: { not: id } },
    select: { id: true, name: true },
  });
  if (existing) throw new Error(`${newSeat} 자리에 이미 ${existing.name}이(가) 있습니다`);

  await prisma.student.update({ where: { id }, data: { seat: newSeat.trim() } });
  revalidatePath("/students");
}

// 좌석 맞교환
export async function swapStudentSeats(id1: string, id2: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  const [s1, s2] = await Promise.all([
    prisma.student.findUnique({ where: { id: id1 }, select: { seat: true } }),
    prisma.student.findUnique({ where: { id: id2 }, select: { seat: true } }),
  ]);
  if (!s1 || !s2) throw new Error("학생을 찾을 수 없습니다");

  // 임시로 null 처리 후 교환 (constraint 충돌 방지)
  await prisma.$transaction([
    prisma.student.update({ where: { id: id1 }, data: { seat: null } }),
    prisma.student.update({ where: { id: id2 }, data: { seat: s1.seat } }),
    prisma.student.update({ where: { id: id1 }, data: { seat: s2.seat } }),
  ]);
  revalidatePath("/students");
}

export async function updateStudentStatus(
  id: string,
  status: "ACTIVE" | "INACTIVE" | "GRADUATED"
) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  await prisma.student.update({ where: { id }, data: { status } });
  // 졸업은 링크를 영구 무효화. 휴원(INACTIVE)은 validateMagicLink 가 기간 중 막고, 복귀하면 기존 링크가 다시 동작
  if (status === "GRADUATED") await revokeAllLinksForStudent(id);
  revalidatePath("/students");
  revalidatePath(`/students/${id}`);
}

export async function updateStudentSeat(studentId: string, seat: string | null) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  // 같은 좌석을 이미 쓰는 학생이 있으면 먼저 비움
  if (seat) {
    await prisma.student.updateMany({
      where: { seat, id: { not: studentId } },
      data: { seat: null },
    });
  }

  await prisma.student.update({ where: { id: studentId }, data: { seat } });
  revalidatePath("/seat-map");
  revalidatePath("/students");
}

export async function patchStudentTextFields(
  id: string,
  fields: { studentInfo?: string; changeNote?: string; dailyNote?: string }
) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);
  for (const v of [fields.studentInfo, fields.changeNote, fields.dailyNote]) {
    if (v !== undefined && (typeof v !== "string" || v.length > TEXT_FIELD_MAX)) {
      throw new Error(`메모는 ${TEXT_FIELD_MAX}자 이하로 입력하세요`);
    }
  }
  const dailyNoteChange = fields.dailyNote !== undefined
    ? {
        dailyNote: fields.dailyNote || null,
        dailyNoteDate: fields.dailyNote ? todayKST() : null,
      }
    : {};
  await prisma.student.update({
    where: { id },
    data: {
      ...(fields.studentInfo !== undefined && { studentInfo: fields.studentInfo || null }),
      ...(fields.changeNote !== undefined && { changeNote: fields.changeNote || null }),
      ...dailyNoteChange,
    },
  });
  revalidatePath("/attendance");
}

type CheckDateKey = "vocabTestDate" | "pledgeDate" | "mockAnalysisDate" | "schoolAnalysisDate" | "plannerSentDate" | "weeklyPlanDate";
// 보안: key 가 Prisma data 의 컬럼명으로 그대로 쓰이므로 런타임 화이트리스트 필수
// (없으면 mentorId·seat·birthDate 등 임의 컬럼을 덮어쓰거나 전 학생 일괄 초기화 가능)
const CHECK_DATE_KEYS: readonly string[] = [
  "vocabTestDate", "pledgeDate", "mockAnalysisDate", "schoolAnalysisDate", "plannerSentDate", "weeklyPlanDate",
];
function assertCheckDateKey(key: unknown): asserts key is CheckDateKey {
  if (typeof key !== "string" || !CHECK_DATE_KEYS.includes(key)) {
    throw new Error("올바르지 않은 항목입니다");
  }
}

export async function patchStudentCheckDate(
  id: string,
  key: CheckDateKey,
  date: string | null  // "YYYY-MM-DD" or null to clear
) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);
  assertCheckDateKey(key);
  const value = date ? new Date(date) : null;
  if (value && Number.isNaN(value.getTime())) throw new Error("날짜 형식이 올바르지 않습니다");
  await prisma.student.update({
    where: { id },
    data: { [key]: value },
  });
  revalidatePath("/attendance");
}

// 분석지 정시 면제 토글: 정시 학생은 분석지 제출 면제. 면제 설정 시 해당 분석지 일자도 함께 정리.
type AnalysisExemptKey = "mockAnalysisExempt" | "schoolAnalysisExempt";

export async function patchStudentAnalysisExempt(
  id: string,
  key: AnalysisExemptKey,
  exempt: boolean
) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);
  if (key !== "mockAnalysisExempt" && key !== "schoolAnalysisExempt") {
    throw new Error("올바르지 않은 항목입니다");
  }
  const isExempt = exempt === true;
  // 면제 설정 시 같은 카테고리의 일자도 함께 비움 (제출 데이터 + 면제 동시 보유 방지)
  const dateKey = key === "mockAnalysisExempt" ? "mockAnalysisDate" : "schoolAnalysisDate";
  await prisma.student.update({
    where: { id },
    data: isExempt
      ? { [key]: true, [dateKey]: null }
      : { [key]: false },
  });
  revalidatePath("/attendance");
}

export async function resetWeeklyCheckDates() {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  await prisma.student.updateMany({
    where: { status: "ACTIVE" },
    data: { weeklyPlanDate: null },
  });
  revalidatePath("/attendance");
}

/**
 * ACTIVE 학생 전체에 대해 특정 체크 키만 일괄 초기화.
 * 모의고사/내신 분석지처럼 새 분석 사이클을 시작할 때 미제출자 가시화 용도.
 */
export async function resetCheckDateForAll(key: CheckDateKey) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);
  assertCheckDateKey(key);

  await prisma.student.updateMany({
    where: { status: "ACTIVE" },
    data: { [key]: null },
  });
  revalidatePath("/attendance");
}

// ── 학년 일괄 승급 (dry-run 프리뷰 → 확인 후 적용) ──────────────

export interface GradePromotionPreviewRow {
  studentId: string;
  name: string;
  before: string;
  after: string;
  action: PromotionAction;
}

export async function previewGradePromotion(): Promise<GradePromotionPreviewRow[]> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireFullAccess(session.user.role);

  const students = await prisma.student.findMany({
    where: { ...NOT_DEMO, status: "ACTIVE" },
    select: { id: true, name: true, grade: true },
    orderBy: { name: "asc" },
  });

  return students.map((s) => {
    const { after, action } = promoteGrade(s.grade);
    return { studentId: s.id, name: s.name, before: s.grade, after, action };
  });
}

export async function applyGradePromotion(changes: { studentId: string; after: string }[]) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireFullAccess(session.user.role);

  if (changes.length === 0) return { updated: 0 };

  await prisma.$transaction(
    changes.map((c) =>
      prisma.student.update({
        where: { id: c.studentId },
        data: { grade: c.after },
      })
    )
  );

  revalidatePath("/students");
  return { updated: changes.length };
}

export async function getStudents() {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  return prisma.student.findMany({
    where: NOT_DEMO,
    include: { mentor: { select: { id: true, name: true } } },
    orderBy: [{ status: "asc" }, { name: "asc" }],
  });
}

export async function getStudent(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  return prisma.student.findUnique({
    where: { id },
    include: {
      mentor: { select: { id: true, name: true } },
      schedules: true,
      attendances: { orderBy: { date: "desc" }, take: 30 },
      merits: { orderBy: { date: "desc" }, take: 20 },
      mentorings: {
        orderBy: { scheduledAt: "desc" },
        take: 10,
        include: { mentor: { select: { name: true } } },
      },
      academicPlans: { orderBy: [{ year: "desc" }, { month: "desc" }] },
      consultations: { orderBy: { scheduledAt: "desc" }, take: 10 },
    },
  });
}
