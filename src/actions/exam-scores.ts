"use server";

import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { requireAnyStaff } from "@/lib/roles";
import { revalidatePath } from "next/cache";
import { ExamType } from "@/generated/prisma";
import { NOT_DEMO } from "@/lib/student-filters";

export async function getExamScores(studentId: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  return prisma.examScore.findMany({
    where: { studentId },
    orderBy: { examDate: "desc" },
  });
}

/**
 * 시험명 typeahead 소스. 주어진 시험 종류에서 최근에 입력된 examName 을
 * 중복 제거 + 최신순으로 최대 10개 반환.
 */
export async function getExamNameSuggestions(examType: ExamType): Promise<string[]> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  // examName 별 가장 최근 examDate 순 — 최신 입력부터 노출.
  // Prisma distinct 는 메모리에서 걸러 해당 종류 전체 행을 가져오므로 DB 에서 groupBy 로 집계 (egress 절감)
  const rows = await prisma.examScore.groupBy({
    by: ["examName"],
    where: { examType },
    _max: { examDate: true },
    orderBy: { _max: { examDate: "desc" } },
    take: 10,
  });

  return rows
    .map((r) => r.examName)
    .filter((n): n is string => typeof n === "string" && n.trim().length > 0);
}

export async function createExamScore(data: {
  studentId: string;
  examType: ExamType;
  examName: string;
  examDate: string;
  subject: string;
  rawScore?: number;
  grade?: number;
  percentile?: number;
  notes?: string;
}) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  const record = await prisma.examScore.create({
    data: {
      studentId: data.studentId,
      examType: data.examType,
      examName: data.examName,
      examDate: new Date(data.examDate),
      subject: data.subject,
      rawScore: data.rawScore ?? null,
      grade: data.grade ?? null,
      percentile: data.percentile ?? null,
      notes: data.notes ?? null,
    },
  });

  revalidatePath(`/students/${data.studentId}`);
  return record;
}

export async function updateExamScore(id: string, data: {
  studentId: string;
  examType: ExamType;
  examName: string;
  examDate: string;
  subject: string;
  rawScore?: number;
  grade?: number;
  percentile?: number;
  notes?: string;
}) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  const record = await prisma.examScore.update({
    where: { id },
    data: {
      examType: data.examType,
      examName: data.examName,
      examDate: new Date(data.examDate),
      subject: data.subject,
      rawScore: data.rawScore ?? null,
      grade: data.grade ?? null,
      percentile: data.percentile ?? null,
      notes: data.notes ?? null,
    },
  });

  revalidatePath(`/students/${data.studentId}`);
  return record;
}

export async function deleteExamScore(id: string, studentId: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  await prisma.examScore.delete({ where: { id } });
  revalidatePath(`/students/${studentId}`);
}

export interface ExamScoreCSVRow {
  studentName: string;
  examType: string;
  examName: string;
  examDate: string;
  subject: string;
  rawScore?: number;
  grade?: number;
  percentile?: number;
  notes?: string;
}

const MAX_IMPORT_ROWS = 5000;

export async function bulkImportExamScores(rows: ExamScoreCSVRow[]): Promise<{
  created: number;
  errors: { row: number; studentName: string; reason: string }[];
}> {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireAnyStaff(session.user.role);

  if (!Array.isArray(rows)) throw new Error("가져올 데이터 형식이 올바르지 않습니다");
  if (rows.length > MAX_IMPORT_ROWS) {
    throw new Error(`한 번에 최대 ${MAX_IMPORT_ROWS}행까지 가져올 수 있습니다`);
  }

  // Load all students once
  const students = await prisma.student.findMany({ where: NOT_DEMO, select: { id: true, name: true } });
  const studentMap = new Map(students.map((s) => [s.name.trim(), s.id]));

  const EXAM_TYPE_MAP: Record<string, ExamType> = {
    공식모의고사: "OFFICIAL_MOCK",
    평가원: "OFFICIAL_MOCK",
    수능: "OFFICIAL_MOCK",
    official_mock: "OFFICIAL_MOCK",
    OFFICIAL_MOCK: "OFFICIAL_MOCK",
    사설모의고사: "PRIVATE_MOCK",
    사설: "PRIVATE_MOCK",
    private_mock: "PRIVATE_MOCK",
    PRIVATE_MOCK: "PRIVATE_MOCK",
    학교내신: "SCHOOL_EXAM",
    내신: "SCHOOL_EXAM",
    school_exam: "SCHOOL_EXAM",
    SCHOOL_EXAM: "SCHOOL_EXAM",
  };

  let created = 0;
  const errors: { row: number; studentName: string; reason: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 2; // 1-indexed + header

    const studentId = studentMap.get(row.studentName.trim());
    if (!studentId) {
      errors.push({ row: rowNum, studentName: row.studentName, reason: "등록된 학생을 찾을 수 없습니다" });
      continue;
    }

    const examType = EXAM_TYPE_MAP[row.examType.trim()];
    if (!examType) {
      errors.push({ row: rowNum, studentName: row.studentName, reason: `시험종류 인식 불가: "${row.examType}"` });
      continue;
    }

    const examDate = new Date(row.examDate.trim());
    if (isNaN(examDate.getTime())) {
      errors.push({ row: rowNum, studentName: row.studentName, reason: `날짜 형식 오류: "${row.examDate}"` });
      continue;
    }

    try {
      await prisma.examScore.create({
        data: {
          studentId,
          examType,
          examName: row.examName.trim(),
          examDate,
          subject: row.subject.trim(),
          rawScore: row.rawScore ?? null,
          grade: row.grade ?? null,
          percentile: row.percentile ?? null,
          notes: row.notes?.trim() || null,
        },
      });
      created++;
    } catch {
      errors.push({ row: rowNum, studentName: row.studentName, reason: "저장 실패" });
    }
  }

  revalidatePath("/students");
  return { created, errors };
}
