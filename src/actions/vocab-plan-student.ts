"use server";

import { revalidatePath } from "next/cache";
import { validateMagicLink } from "@/lib/student-auth";
import {
  createVocabDeferral,
  getStudentVocabPlan,
  startPlanItem,
  startRetake,
  type StudentVocabPlanView,
} from "@/lib/vocab-plan-core";

// 학생 포털 영단어 진도 — 매직링크 토큰 인증. 핵심 로직은 src/lib/vocab-plan-core.ts (학생 앱과 공용).
// 시작 액션은 응시 토큰을 돌려주고, 화면이 /v/[응시 토큰] 으로 보낸다.

async function studentOf(token: string) {
  const session = await validateMagicLink(token);
  if (!session) throw new Error("인증이 만료되었습니다");
  return session.student;
}

export async function getMyVocabPlan(token: string): Promise<StudentVocabPlanView> {
  const student = await studentOf(token);
  return getStudentVocabPlan(student.id);
}

/** 진도 시험 시작(이미 시작했으면 이어 보기) → 응시 토큰 */
export async function startMyPlanItem(
  token: string,
  kind: "DAILY" | "WEEKLY",
  dayFrom: number,
  reviewed: boolean,
): Promise<{ attemptToken: string }> {
  const student = await studentOf(token);
  const started = await startPlanItem(student.id, { kind, dayFrom, reviewed });
  return { attemptToken: started.token };
}

/** 재시험 시작(열린 재시험이 있으면 이어 보기) — rootAttemptId 는 첫 응시 id → 응시 토큰 */
export async function startMyRetake(token: string, rootAttemptId: string): Promise<{ attemptToken: string }> {
  const student = await studentOf(token);
  const started = await startRetake(student.id, rootAttemptId);
  return { attemptToken: started.token };
}

/** 영단어 시험 연기 신청 — 직원 승인 후 일정이 밀린다. 날짜는 "YYYY-MM-DD", 지난 날짜는 3일 전까지 */
export async function requestMyDeferral(
  token: string,
  input: { fromDate: string; toDate: string; reason: string },
) {
  const student = await studentOf(token);
  const created = await createVocabDeferral(
    { id: student.id, name: student.name },
    { fromDate: input.fromDate, toDate: input.toDate, reason: input.reason },
    { by: "STUDENT", name: student.name },
  );
  revalidatePath(`/s/${token}/vocab`);
  return created;
}
