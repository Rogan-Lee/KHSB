"use server";

import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { requireStaff } from "@/lib/roles";
import { revalidatePath } from "next/cache";
import { VocabEnrollReason } from "@/generated/prisma";
import { NOT_DEMO } from "@/lib/student-filters";

// ── 대상자 등록 ──
export async function enrollVocabTest(studentId: string, reason: VocabEnrollReason) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  await prisma.vocabTestEnrollment.upsert({
    where: { studentId },
    create: { studentId, reason, isActive: true, enrolledById: session.user.id },
    update: { reason, isActive: true, unenrolledAt: null, enrolledById: session.user.id },
  });

  revalidatePath("/vocab-test");
  revalidatePath("/attendance");
}

// ── 대상자 일괄 등록 ──
export async function bulkEnrollVocabTest(studentIds: string[], reason: VocabEnrollReason) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  for (const studentId of studentIds) {
    await prisma.vocabTestEnrollment.upsert({
      where: { studentId },
      create: { studentId, reason, isActive: true, enrolledById: session.user.id },
      update: { reason, isActive: true, unenrolledAt: null, enrolledById: session.user.id },
    });
  }

  revalidatePath("/vocab-test");
  revalidatePath("/attendance");
}

// ── 대상자 해제 ──
export async function unenrollVocabTest(studentId: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  await prisma.vocabTestEnrollment.update({
    where: { studentId },
    data: { isActive: false, unenrolledAt: new Date() },
  });

  revalidatePath("/vocab-test");
  revalidatePath("/attendance");
}

// ── 성적 입력 ──
export async function createVocabScore(formData: FormData) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  const studentId = formData.get("studentId") as string;
  const testDate = formData.get("testDate") as string;
  const totalWords = Number(formData.get("totalWords"));
  const correctWords = Number(formData.get("correctWords"));
  const notes = (formData.get("notes") as string) || null;

  if (!studentId || !testDate || !totalWords) throw new Error("필수 입력값이 없습니다");
  if (
    !Number.isInteger(totalWords) || totalWords < 1 || totalWords > 1000 ||
    !Number.isInteger(correctWords) || correctWords < 0 || correctWords > totalWords
  ) {
    throw new Error("문항 수·정답 수를 확인하세요");
  }
  if (Number.isNaN(new Date(testDate).getTime())) throw new Error("시험일이 올바르지 않습니다");
  if (notes && notes.length > 1000) throw new Error("메모는 1000자 이하로 입력하세요");

  const score = totalWords > 0 ? Math.round((correctWords / totalWords) * 100) : 0;

  await prisma.vocabTestScore.create({
    data: {
      studentId,
      testDate: new Date(testDate),
      totalWords,
      correctWords,
      score,
      notes,
      createdById: session.user.id,
    },
  });

  revalidatePath("/vocab-test");
}

// ── 성적 삭제 ──
export async function deleteVocabScore(id: string) {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  await prisma.vocabTestScore.delete({ where: { id } });
  revalidatePath("/vocab-test");
}

// ── 고3 영어 3등급 이하 자동 추천 후보 조회 ──
export async function getVocabAutoRecommendations() {
  const session = await auth();
  if (!session?.user) throw new Error("Unauthorized");
  requireStaff(session.user.role);

  // 고3 학생 중 영어 모의고사 최근 등급 3 이상인 학생
  const students = await prisma.student.findMany({
    where: {
      ...NOT_DEMO,
      status: "ACTIVE",
      grade: { contains: "3" }, // 고3, 3학년 등
      examScores: {
        some: {
          subject: { contains: "영어" },
          grade: { gte: 3 },
        },
      },
    },
    select: {
      id: true,
      name: true,
      grade: true,
      school: true,
      vocabEnrollment: { select: { isActive: true } },
      examScores: {
        where: { subject: { contains: "영어" } },
        orderBy: { examDate: "desc" },
        take: 1,
        select: { grade: true, examName: true, examDate: true },
      },
    },
    orderBy: { name: "asc" },
  });

  return students.filter((s) => !s.vocabEnrollment?.isActive);
}
